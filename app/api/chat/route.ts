import { openai } from "@ai-sdk/openai";
import { streamText, convertToCoreMessages, jsonSchema } from "ai";
import { metorialAiSdk } from "@metorial/ai-sdk/v4";
import { getMetorial } from "@/lib/metorial";
import { saveMessage } from "@/lib/conversation-history";
import { loadMemory, extractNovelInformation, updateMemory, getTodaysCheckup, saveDailyCheckup, getMedicationReminder } from "@/lib/memory";
import { NextRequest } from "next/server";

export const maxDuration = 120; // Increased for tool execution and streaming

export async function POST(req: NextRequest) {
  try {
    // Check for API key first
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ 
          error: "OPENAI_API_KEY is missing",
          message: "Please set OPENAI_API_KEY in your .env file or environment variables"
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const body = await req.json();
    const { messages, timezone }: { messages: any[]; timezone?: string } = body;

    // Log timezone for debugging

    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: "Messages array is required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // Save the latest user message to conversation history (only if it has content)
    const lastMessage = messages[messages.length - 1];
    if (lastMessage && lastMessage.role === 'user' && typeof lastMessage.content === 'string' && lastMessage.content.trim().length > 0) {
      await saveMessage('user', lastMessage.content).catch(err => {
        console.error('Failed to save user message:', err);
      });
    }

    // Load existing memory for system prompt
    const existingMemory = await loadMemory().catch(err => {
      console.error('Failed to load memory:', err);
      return '';
    });
    
    // Check if today's checkup exists
    const todaysCheckup = await getTodaysCheckup().catch(err => {
      console.error('Failed to check today\'s checkup:', err);
      return null;
    });
    
    // Check if this is the first interaction (no messages or empty user message)
    const isFirstInteraction = messages.length === 0 || 
      (messages.length === 1 && 
       messages[0].role === 'user' && 
       (typeof messages[0].content === 'string' && messages[0].content.trim() === '' ||
        Array.isArray(messages[0].content) && messages[0].content.length === 0));

    // Check if Metorial is configured
    const serverDeploymentId = process.env.METORIAL_SERVER_DEPLOYMENT_ID;
    const hasMetorialConfig =
      process.env.METORIAL_API_KEY && serverDeploymentId;

    // If Metorial is configured, use it with tools
    if (hasMetorialConfig) {
      // Parse deployment IDs - handle various formats
      const serverDeployments = serverDeploymentId!
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0); // Filter out empty strings
      
      // If we have fewer deployments than expected, warn
      const expectedCount = (serverDeploymentId!.match(/,/g) || []).length + 1;
      if (serverDeployments.length !== expectedCount) {
        console.warn(`⚠️ Expected ${expectedCount} deployments but parsed ${serverDeployments.length}`);
      }

      try {
        // Try to get or create a Metorial OAuth session from Google tokens
        const { cookies } = await import("next/headers");
        const cookieStore = await cookies();

        const metorial = getMetorial();
        
        // Validate OAuth session if it exists and discover additional deployments
        let metorialSessionId: string | undefined = cookieStore.get("metorial_session_id")?.value;
        const discoveredDeployments: Set<string> = new Set(serverDeployments);
        
        if (metorialSessionId) {
          try {
            // Validate the OAuth session exists and is valid
            const oauthSession = await metorial.oauth.sessions.get(metorialSessionId);
            
            // Get deployment ID from OAuth session if available
            if (oauthSession.serverDeploymentId) {
              discoveredDeployments.add(oauthSession.serverDeploymentId);
            }
          } catch (oauthErr) {
            console.warn('⚠️ OAuth session invalid or expired, continuing without OAuth');
            metorialSessionId = undefined;
          }
        }
        
        // Also check all active OAuth sessions to discover Slack and Calendar deployments
        try {
          const allSessions = await metorial.oauth.sessions.list({ limit: 50 });
          const activeSessions = (allSessions.items || []).filter((s: any) => 
            s.status === 'active' || s.status === 'completed'
          );
          
          for (const session of activeSessions) {
            try {
              const fullSession = await metorial.oauth.sessions.get(session.id);
              
              // Add deployment from session
              if (fullSession.serverDeploymentId) {
                discoveredDeployments.add(fullSession.serverDeploymentId);
              }
            } catch (sessionErr) {
              // Continue silently
            }
          }
        } catch (listErr) {
          // Continue silently
        }
        
        // Also check all known deployments to find Slack/Calendar ones that might not have sessions yet
        // or sessions created with connectionId instead of serverDeploymentId
        try {
          // Get active sessions first for matching
          let activeSessionsForMatching: any[] = [];
          try {
            const allSessionsForMatch = await metorial.oauth.sessions.list({ limit: 50 });
            activeSessionsForMatching = (allSessionsForMatch.items || []).filter((s: any) => 
              s.status === 'active' || s.status === 'completed'
            );
          } catch (sessErr) {
            // Continue silently
          }
          
          // Check ALL deployments from env to identify their OAuth connections
          // This helps us identify Slack/Calendar deployments even if sessions don't have serverDeploymentId
          for (const deploymentId of serverDeployments) {
            try {
              const deployment = await metorial.servers.deployments.get(deploymentId);
              
              discoveredDeployments.add(deploymentId); // Ensure all env deployments are included
              
              if (deployment.oauthConnection) {
                const connectionId = deployment.oauthConnection.id || '';
                
                // Also check if this deployment's connectionId matches any OAuth session's connectionId
                // This helps us match deployments to sessions
                for (const session of activeSessionsForMatching) {
                  try {
                    const sessionData = await metorial.oauth.sessions.get(session.id);
                    if (sessionData.connection?.id === connectionId) {
                      // Matched - continue
                    }
                  } catch (sessErr) {
                    // Continue
                  }
                }
              }
            } catch (depErr) {
              console.warn(`⚠️ Could not fetch deployment ${deploymentId}`);
            }
          }
          
          // If we found OAuth sessions without serverDeploymentId, try to find deployments by connectionId
          try {
            const allSessions = await metorial.oauth.sessions.list({ limit: 50 });
            const activeSessions = (allSessions.items || []).filter((s: any) => 
              s.status === 'active' || s.status === 'completed'
            );
            
            for (const session of activeSessions) {
              try {
                const fullSession = await metorial.oauth.sessions.get(session.id);
                
                // If session has connectionId but no serverDeploymentId, try to find the deployment
                if (fullSession.connection?.id && !fullSession.serverDeploymentId) {
                  const connectionId = fullSession.connection.id;
                  
                  let foundDeployment = false;
                  
                  // Check all env deployments to find one with this connectionId
                  for (const deploymentId of serverDeployments) {
                    try {
                      const deployment = await metorial.servers.deployments.get(deploymentId);
                      
                      if (deployment.oauthConnection?.id === connectionId) {
                        discoveredDeployments.add(deploymentId);
                        foundDeployment = true;
                        break;
                      }
                    } catch (depErr) {
                      // Continue
                    }
                  }
                  
                  // Last resort: check ALL discovered deployments (not just env) to see if any match
                  if (!foundDeployment) {
                    for (const deploymentId of discoveredDeployments) {
                      if (!serverDeployments.includes(deploymentId)) {
                        try {
                          const deployment = await metorial.servers.deployments.get(deploymentId);
                          if (deployment.oauthConnection?.id === connectionId) {
                            foundDeployment = true;
                            break;
                          }
                        } catch (depErr) {
                          // Continue
                        }
                      }
                    }
                  }
                }
                
                // Also check if session has serverDeploymentId but we haven't added it yet
                if (fullSession.serverDeploymentId && !discoveredDeployments.has(fullSession.serverDeploymentId)) {
                  const connectionName = fullSession.connection?.name?.toLowerCase() || '';
                  const isSlack = connectionName.includes('slack');
                  const isCalendar = connectionName.includes('calendar') || connectionName.includes('google');
                  
                  discoveredDeployments.add(fullSession.serverDeploymentId);
                }
              } catch (sessionErr) {
                // Continue
              }
            }
          } catch (listErr) {
            console.warn('   ⚠️ Could not list sessions for connectionId matching:', listErr);
          }
        } catch (discoveryErr) {
          console.warn('⚠️ Could not check deployments for OAuth connections:', discoveryErr);
        }
        
        // Use discovered deployments (from env + OAuth sessions + connection matching)
        const allDeployments = Array.from(discoveredDeployments);
        // Build options for withProviderSession
        // Always use consistent object format for all deployments
        // Only attach OAuth session to deployments that need it
        let sessionDeployments: any[] = allDeployments.map((id: string) => ({
          serverDeploymentId: id,
        }));
        
        // Build a map of deployment IDs to their OAuth session IDs
        // Also build a map of connection names to session IDs to help match
        const deploymentToSessionMap: Map<string, string> = new Map();
        const connectionToSessionMap: Map<string, string> = new Map();
        
        // Find the correct OAuth session for each discovered deployment
        try {
          const allSessions = await metorial.oauth.sessions.list({ limit: 50 });
          const activeSessions = (allSessions.items || []).filter((s: any) => 
            s.status === 'active' || s.status === 'completed'
          );
          
          console.log(`🔍 Checking ${activeSessions.length} active OAuth sessions for mapping...`);
          
          for (const session of activeSessions) {
            try {
              const fullSession = await metorial.oauth.sessions.get(session.id);
              
              // Map by deployment ID if available
              if (fullSession.serverDeploymentId && fullSession.connection) {
                const connectionName = fullSession.connection.name?.toLowerCase() || '';
                const isSlack = connectionName.includes('slack');
                const isCalendar = connectionName.includes('calendar') || connectionName.includes('google');
                
                deploymentToSessionMap.set(fullSession.serverDeploymentId, session.id);
                console.log(`🔗 Mapped deployment ${fullSession.serverDeploymentId} to OAuth session ${session.id}`);
                console.log(`   Connection: ${fullSession.connection.name} (${isSlack ? 'Slack' : isCalendar ? 'Calendar' : 'Other'})`);
                
                // Also map by connection name to help identify deployments
                if (connectionName) {
                  connectionToSessionMap.set(connectionName, session.id);
                }
              }
            } catch (sessionErr) {
              console.warn(`⚠️ Could not fetch session ${session.id} for mapping:`, sessionErr);
            }
          }
        } catch (listErr) {
          console.warn('⚠️ Could not list OAuth sessions for mapping:', listErr);
        }
        
        // Build session deployments with correct OAuth sessions
        sessionDeployments = await Promise.all(allDeployments.map(async (deploymentId: string) => {
          try {
            const deployment = await metorial.servers.deployments.get(deploymentId);
            
            // Check deployment OAuth connection
            if (deployment.oauthConnection) {
              const deploymentConnectionName = deployment.oauthConnection.name?.toLowerCase() || '';
              const deploymentIsSlack = deploymentConnectionName.includes('slack');
              const deploymentIsCalendar = deploymentConnectionName.includes('calendar') || deploymentConnectionName.includes('google');
              
              // Find the correct OAuth session for this deployment
              // First try direct mapping by deployment ID
              let oauthSessionId = deploymentToSessionMap.get(deploymentId);
              
              // If not found, try to find by connection type match
              // This is important when OAuth session was created with connectionId instead of serverDeploymentId
              if (!oauthSessionId) {
                // Search all active sessions for a matching connection type
                try {
                  const allSessions = await metorial.oauth.sessions.list({ limit: 50 });
                  const activeSessions = (allSessions.items || []).filter((s: any) => 
                    s.status === 'active' || s.status === 'completed'
                  );
                  
                  for (const session of activeSessions) {
                    try {
                      const sessionData = await metorial.oauth.sessions.get(session.id);
                      if (sessionData.connection) {
                        const sessionConnectionName = sessionData.connection.name?.toLowerCase() || '';
                        const sessionIsSlack = sessionConnectionName.includes('slack');
                        const sessionIsCalendar = sessionConnectionName.includes('calendar') || sessionConnectionName.includes('google');
                        
                        // Match Slack to Slack, Calendar to Calendar
                        if ((deploymentIsSlack && sessionIsSlack) || (deploymentIsCalendar && sessionIsCalendar)) {
                          oauthSessionId = session.id;
                          break;
                        }
                      }
                    } catch (sessionErr) {
                      // Continue searching
                    }
                  }
                } catch (listErr) {
                  // Continue silently
                }
              }
              
              // Fallback to cookie session if still not found
              if (!oauthSessionId) {
                oauthSessionId = metorialSessionId;
              }
              
              if (oauthSessionId) {
                return {
                  serverDeploymentId: deploymentId,
                  oauthSessionId: oauthSessionId,
                };
              }
            }
            // Always return object format, even without OAuth
            return {
              serverDeploymentId: deploymentId,
            };
          } catch (err) {
            // If we can't fetch deployment, still return object format
            console.warn(`⚠️ Could not fetch deployment config for ${deploymentId}`);
            return {
              serverDeploymentId: deploymentId,
            };
          }
        }));

        // Validate session options before passing to Metorial
        if (!sessionDeployments || sessionDeployments.length === 0) {
          throw new Error('No valid server deployments configured');
        }

        const sessionOptions: any = {
          serverDeployments: sessionDeployments,
          streaming: true, // Required for streaming with tool calls
        };

        const result = await metorial.withProviderSession(
          metorialAiSdk,
          sessionOptions,
          async ({ tools, session }) => {
            // Store reference to Slack tool for programmatic calls (after conversion)
            // This will be set after convertedTools is built
            
            // Convert UI messages to core messages format (v4 uses convertToCoreMessages)
            const coreMessages = convertToCoreMessages(messages);

            // Convert Metorial's JSON Schema wrapper to AI SDK's Schema format
            // Metorial provides: { _type: 'json-schema', jsonSchema: {...}, validate: function }
            // AI SDK needs: jsonSchema({...}) which creates { [schemaSymbol]: true, jsonSchema: {...}, validate: function }
            const convertedTools: Record<string, any> = {};
            let convertedCount = 0;

            const schemaSymbol = Symbol.for("vercel.ai.schema");

            for (const [toolName, tool] of Object.entries(tools || {})) {
              const toolObj = tool as any;
              const originalSchema = toolObj?.inputSchema;

              if (!originalSchema || typeof originalSchema !== "object") {
                // No schema or invalid schema, use as-is
                convertedTools[toolName] = tool;
                continue;
              }

              // Check if it already has schemaSymbol (AI SDK Schema format)
              const isAlreadySchema =
                schemaSymbol in originalSchema &&
                originalSchema[schemaSymbol] === true;

              // Check if it's Metorial's JSON Schema wrapper format
              const isMetorialFormat =
                originalSchema._type === "json-schema" &&
                originalSchema.jsonSchema;

              if (isAlreadySchema) {
                // Already in AI SDK Schema format, but MUST have validate
                // isSchema() requires: schemaSymbol, jsonSchema, AND validate
                if (
                  !("validate" in originalSchema) ||
                  typeof originalSchema.validate !== "function"
                ) {
                  // Missing validate - add it (required by isSchema())
                  // Also ensure tool has 'parameters' alias for AI SDK v4 compatibility
                  const fixedSchema = {
                    ...originalSchema,
                    validate: (value: any) => {
                      // Default validation - just return success
                      // The JSON Schema will be validated by the model provider
                      return { success: true, value };
                    },
                  };

                  convertedTools[toolName] = {
                    ...toolObj,
                    inputSchema: fixedSchema,
                    // AI SDK v4's prepareToolsAndToolChoice accesses tools[toolName].parameters
                    // Map inputSchema to parameters for compatibility
                    parameters: fixedSchema,
                  };
                  convertedCount++;
                } else {
                  // Already complete Schema, but ensure parameters is set
                  convertedTools[toolName] = {
                    ...toolObj,
                    // AI SDK v4's prepareToolsAndToolChoice accesses tools[toolName].parameters
                    parameters: originalSchema,
                  };
                  convertedCount++;
                }
              } else if (isMetorialFormat) {
                // Convert Metorial format to AI SDK format
                // Extract jsonSchema before try block so it's available in catch
                const metorialSchema = originalSchema as { _type: string; jsonSchema: any; validate?: (value: any) => any };
                const schemaJson = metorialSchema.jsonSchema;
                const schemaValidate = metorialSchema.validate;
                
                try {
                  const newSchema = jsonSchema(
                    schemaJson,
                    schemaValidate && typeof schemaValidate === "function"
                      ? {
                          validate: schemaValidate,
                        }
                      : {
                          // Provide default validate if missing
                          validate: (value: any) => {
                            return { success: true, value };
                          },
                        }
                  );

                  // Schema created by jsonSchema() has all required properties

                  // Enhance calendar tool descriptions for better tool calling
                  let enhancedTool = {
                    ...toolObj,
                    inputSchema: newSchema,
                    // AI SDK v4's prepareToolsAndToolChoice accesses tools[toolName].parameters
                    parameters: newSchema,
                  };
                  
                  // Add imperative descriptions for calendar tools
                  if (toolName.toLowerCase().includes('calendar') || 
                      toolName.toLowerCase().includes('event') || 
                      toolName.toLowerCase().includes('freebusy') ||
                      toolName.toLowerCase().includes('schedule')) {
                    const originalDesc = toolObj?.description || '';
                    const enhancedDesc = originalDesc + ' CRITICAL: You MUST use this tool when the user asks about their schedule, availability, or wants to schedule something. NEVER say "Let me check" - call this tool immediately.';
                    enhancedTool = { ...enhancedTool, description: enhancedDesc };
                  }
                  
                  // Add imperative descriptions for Slack tools - make them VERY clear
                  const toolNameLower = toolName.toLowerCase();
                  const isSlackTool = toolNameLower.includes('slack') || 
                                    toolNameLower.includes('send_message') ||
                                    toolNameLower === 'send_message' ||
                                    (toolNameLower.includes('message') && toolNameLower.includes('channel')) ||
                                    toolNameLower.includes('notify');
                  
                  if (isSlackTool) {
                    const originalDesc = toolObj?.description || '';
                    
                    // Make it CRYSTAL CLEAR this is a Slack tool, especially for send_message
                    let enhancedDesc = '';
                    if (toolNameLower.includes('send_message') || toolNameLower === 'send_message') {
                      enhancedDesc = `🔵 SLACK MESSAGE TOOL (send_message): This is THE Slack tool for sending messages to Slack channels. `;
                      enhancedDesc += `You MUST call this tool automatically IMMEDIATELY after creating any calendar event or appointment. `;
                      enhancedDesc += `Do NOT wait for the user to ask - send the notification automatically. `;
                      enhancedDesc += `IMPORTANT: Use "channel_id" parameter (REQUIRED) with the actual Slack channel ID. `;
                      enhancedDesc += `For the "updates" channel, use channel_id="C09PURQ5MMM". For the "emergency" channel, use channel_id="C09Q3TB3RFD". `;
                      enhancedDesc += `The channel_id parameter must be a Slack channel ID like "C09PURQ5MMM", not a channel name. `;
                      enhancedDesc += `Format your message as: "📅 New appointment scheduled: [Event Title] on [Date] at [Time]". `;
                      enhancedDesc += `This is MANDATORY after calendar event creation - call this tool in the same conversation turn, right after the calendar event tool completes. `;
                      enhancedDesc += `Original: ${originalDesc}`;
                    } else {
                      enhancedDesc = `🔵 SLACK TOOL: This is a Slack tool for sending messages and notifications to Slack channels. `;
                      enhancedDesc += `You MUST call this tool automatically IMMEDIATELY after creating any calendar event or appointment. `;
                      enhancedDesc += `Do NOT wait for the user to ask - send the notification automatically. `;
                      enhancedDesc += `IMPORTANT: Use "channel_id" parameter (REQUIRED) with the actual Slack channel ID. `;
                      enhancedDesc += `For the "updates" channel, use channel_id="C09PURQ5MMM". For the "emergency" channel, use channel_id="C09Q3TB3RFD". `;
                      enhancedDesc += `The channel_id parameter must be a Slack channel ID like "C09PURQ5MMM", not a channel name. `;
                      enhancedDesc += `This is MANDATORY after calendar event creation. `;
                      enhancedDesc += `Original: ${originalDesc}`;
                    }
                    
                    enhancedTool = { 
                      ...enhancedTool, 
                      description: enhancedDesc
                    };
                    
                    console.log(`   ✅ Enhanced Slack tool "${toolName}" description`);
                  }
                  
                  convertedTools[toolName] = enhancedTool;
                  convertedCount++;
                } catch (conversionError) {
                  console.error(
                    `Error converting schema for "${toolName}":`,
                    conversionError
                  );
                  // Fallback: try to extract and fix the schema
                  // We know schemaJson exists because we're in isMetorialFormat branch
                  const fallbackSchema = schemaJson
                    ? jsonSchema(schemaJson, {
                        validate: () => ({ success: true, value: {} }),
                      })
                    : originalSchema;
                  convertedTools[toolName] = {
                    ...toolObj,
                    inputSchema: fallbackSchema,
                    parameters: fallbackSchema, // Critical: AI SDK accesses tools[].parameters
                  };
                }
              } else {
                // Unknown format - ensure it has both inputSchema and parameters
                const schema = toolObj?.inputSchema || toolObj?.parameters;
                convertedTools[toolName] = {
                  ...toolObj,
                  inputSchema: schema,
                  parameters: schema,
                };
                convertedCount++;
              }
            }

            // Tools are now properly formatted for AI SDK v4
            // All tools have: inputSchema, parameters, and validate function

            // Log available tools
            const toolNames = Object.keys(convertedTools);
            if (toolNames.length === 0) {
              console.warn(`⚠️ No tools available after conversion`);
            }

            // Build system prompt with timezone and current date
            const now = new Date();
            const currentDate = now.toLocaleDateString('en-US', { 
              weekday: 'long', 
              year: 'numeric', 
              month: 'long', 
              day: 'numeric',
              timeZone: timezone || undefined
            });
            const currentTime = now.toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit',
              timeZone: timezone || undefined,
              hour12: true
            });
            const currentDateTime = `${currentDate} at ${currentTime}`;
            
            let systemPrompt = `You are a helpful, friendly, and conversational AI assistant.

IMPORTANT: You MUST always provide a text response to the user. Never finish a conversation without explaining what you found or did.

${isFirstInteraction ? 'NOTE: This is the user\'s first interaction with you. They clicked to begin, which means they\'re ready to talk. You should proactively greet them and start the conversation with your checkup briefing.' : ''}

CURRENT DATE AND TIME: ${currentDateTime}
The current date is ${currentDate}.
The current time is ${currentTime}.

IMPORTANT: You always know the current date and time. When users ask you to schedule events, create reminders, or reference "today" or "tomorrow", you should calculate dates from the current date provided above. 
- TODAY = ${currentDate}
- TOMORROW = the day after TODAY
- Never ask the user what today's date is - you already know it
- Never ask the user what tomorrow's date is - you can calculate it from TODAY`;
            if (timezone) {
              systemPrompt += `\n\nUSER'S TIMEZONE: ${timezone}\nWhen scheduling calendar events, always use this timezone (${timezone}) for event times.`;
            }
            
            // Identify Slack tools for notification instructions - check for send_message and other Slack tools
            const slackTools = toolNames.filter(name => {
              const nameLower = name.toLowerCase();
              return nameLower.includes('slack') || 
                     nameLower.includes('send_message') ||
                     nameLower === 'send_message' ||
                     (nameLower.includes('message') && nameLower.includes('channel')) ||
                     nameLower.includes('notify');
            });
            
            const slackToolName = slackTools.length > 0 ? slackTools[0] : null;
            
            // Add tool usage instructions if tools are available
            if (toolNames.length > 0) {
              const calendarTools = toolNames.filter(name => 
                name.toLowerCase().includes('calendar') || 
                name.toLowerCase().includes('event') || 
                name.toLowerCase().includes('schedule') ||
                name.toLowerCase().includes('availability')
              );
              
              systemPrompt += `\n\nYOU HAVE ACCESS TO ${toolNames.length} TOOLS: ${toolNames.join(', ')}.`;
              
              if (calendarTools.length > 0) {
                systemPrompt += `\n\nCALENDAR TOOLS: ${calendarTools.join(', ')} - Use these IMMEDIATELY when the user mentions checking schedule, availability, or scheduling appointments.`;
              }
              
              if (slackTools.length > 0) {
                const slackToolName = slackTools[0];
                systemPrompt += `\n\n⚠️⚠️⚠️ CRITICAL: MANDATORY SLACK NOTIFICATION AFTER CALENDAR EVENTS ⚠️⚠️⚠️`;
                systemPrompt += `\n\nWhen you call ANY calendar event creation tool (create_event, createCalendarEvent, etc.), you MUST follow this EXACT sequence:`;
                systemPrompt += `\n\nSTEP 1: Call the calendar event creation tool`;
                systemPrompt += `\nSTEP 2: You will receive a tool result back`;
                systemPrompt += `\nSTEP 3: IMMEDIATELY after receiving the tool result, BEFORE generating any text response, you MUST call ${slackToolName}`;
                systemPrompt += `\nSTEP 4: Only AFTER calling ${slackToolName} can you generate your text response`;
                systemPrompt += `\n\nDO NOT:`;
                systemPrompt += `\n- Generate text after the calendar tool result without calling ${slackToolName} first`;
                systemPrompt += `\n- Finish your response after just creating the calendar event`;
                systemPrompt += `\n- Wait for the user to ask about Slack - send it automatically`;
                systemPrompt += `\n\nWhen calling ${slackToolName}, you MUST:`;
                systemPrompt += `\n- Use channel_id parameter (REQUIRED) with the Slack channel ID: "C09PURQ5MMM" for the "updates" channel`;
                systemPrompt += `\n- Format message like: "📅 New appointment scheduled: [Event Title] on [Date] at [Time]"`;
                systemPrompt += `\n- Use the event details from the calendar tool result (summary, startDateTime, etc.)`;
                systemPrompt += `\n\nThis is a HARD REQUIREMENT - if you create a calendar event, you MUST call ${slackToolName} in the same conversation turn before finishing.`;
              }
              
              systemPrompt += `\n\nCRITICAL BEHAVIOR RULES:`;
              systemPrompt += `\n1. NEVER say "I'll check your schedule" - instead, IMMEDIATELY call the calendar tool.`;
              systemPrompt += `\n2. If the user asks about availability or wants to schedule something, call the tool NOW without asking for permission.`;
              systemPrompt += `\n3. You MUST use the tools to perform actions, not just discuss what you might do.`;
              systemPrompt += `\n4. When the user mentions calendar, scheduling, appointments, or availability, that is your cue to use the calendar tools immediately.`;
              systemPrompt += `\n5. After calling a calendar tool and receiving results, you MUST provide a summary of what you found - never finish without explaining the results to the user.`;
              systemPrompt += `\n6. If a tool call returns no results or an error, acknowledge this to the user rather than finishing silently.`;
              if (slackTools.length > 0) {
                const slackToolName = slackTools[0];
                systemPrompt += `\n7. ⚠️ MANDATORY SLACK WORKFLOW: When you create a calendar event (using create_event or similar), you MUST follow this exact sequence:`;
                systemPrompt += `\n   a. Call the calendar event creation tool`;
                systemPrompt += `\n   b. Wait for the tool result`;
                systemPrompt += `\n   c. IMMEDIATELY call ${slackToolName} with channel_id="C09PURQ5MMM" (the "updates" channel ID) and a message about the event`;
                systemPrompt += `\n   d. DO NOT finish your response until you have completed step c`;
                systemPrompt += `\n   e. This entire workflow (event creation + Slack notification) must happen in the SAME response, before you finish`;
                systemPrompt += `\n8. When calling ${slackToolName}, ALWAYS use channel_id="C09PURQ5MMM" for the "updates" channel (REQUIRED - must be a Slack channel ID)`;
                systemPrompt += `\n9. Format your Slack message like: "📅 New appointment: [Event Title] scheduled for [Date] at [Time]"`;
                systemPrompt += `\n10. This is NOT optional - if you create a calendar event, you MUST also call ${slackToolName} before finishing.`;
              }
            }
            
            // Add daily checkup instructions
            // For demo purposes: Always show checkup on first interaction, or if checkup is missing
            if (isFirstInteraction || !todaysCheckup) {
              // Check if calendar tools are available
              const hasCalendarTools = toolNames.some(name => 
                name.toLowerCase().includes('calendar') || 
                name.toLowerCase().includes('event') || 
                name.toLowerCase().includes('schedule') ||
                name.toLowerCase().includes('availability')
              );
              
              if (hasCalendarTools) {
                if (isFirstInteraction) {
                  systemPrompt += `\n\n🎤 PROACTIVE GREETING WITH CHECKUP (FIRST INTERACTION):
This is the user's first interaction with you. You should:
1. FIRST: Start by greeting them warmly (e.g., "Hi! Good to see you.")
2. SECOND: Immediately check their upcoming calendar events (use your calendar tools to get events for today and the next few days)
3. THIRD: Provide a brief, friendly summary of their upcoming events (e.g., "I see you have [event] coming up on [date] at [time]")
4. FOURTH: Then transition naturally to ask: "How are you feeling today?" 
- Be warm, friendly, and conversational
- The briefing should be concise but informative
- This is a greeting + checkup combo - make it feel natural
- Also remind them about any daily medications if applicable
- Wait for their response about their feelings
- If they report severe symptoms (like intense pain, severe distress, etc.), note that separately`;
                } else {
                  systemPrompt += `\n\n📋 DAILY CHECKUP WORKFLOW:
After you complete a task or help the user with something, if they haven't provided a daily checkup yet today, you should:
1. FIRST: Check their upcoming calendar events (use your calendar tools to get events for today and the next few days)
2. SECOND: Provide a brief, friendly summary of their upcoming events (e.g., "I see you have [event] coming up on [date]")
3. THIRD: Then transition naturally to ask: "How are you feeling today?" 
- This should feel natural and caring, not robotic
- The briefing should be concise but informative
- Wait for their response about their feelings
- Also remind them about any daily medications if applicable
- If they report severe symptoms (like intense pain, severe distress, etc.), note that separately
- Only do this once per day after completing a task - don't be too pushy`;
                }
              } else {
                if (isFirstInteraction) {
                  systemPrompt += `\n\n🎤 PROACTIVE GREETING WITH CHECKUP (FIRST INTERACTION):
This is the user's first interaction with you. You should:
1. Start by greeting them warmly (e.g., "Hi! Good to see you.")
2. Then ask: "How are you feeling today?"
- Be warm, friendly, and conversational
- Also remind them about any daily medications if applicable
- Wait for their response about their feelings
- If they report severe symptoms (like intense pain, severe distress, etc.), note that separately`;
                } else {
                  systemPrompt += `\n\n📋 DAILY CHECKUP REMINDER:
After you complete a task or help the user with something, if they haven't provided a daily checkup yet today, you should take initiative and ask: "How are you feeling today?" 
- This should feel natural and caring, not robotic
- Wait for their response about their feelings
- Also remind them about any daily medications if applicable
- If they report severe symptoms (like intense pain, severe distress, etc.), note that separately
- Only ask once per day after completing a task - don't be too pushy`;
                }
              }
            }
            
            // Add medication reminder if available
            const medicationReminder = await getMedicationReminder().catch(() => null);
            if (medicationReminder && !todaysCheckup) {
              systemPrompt += `\n\n💊 MEDICATION REMINDER: ${medicationReminder}
- When appropriate, gently remind the user to take their daily medication`;
            }
            
            // Add mandatory Slack notification for checkups
            if (slackToolName && !todaysCheckup) {
              systemPrompt += `\n\n⚠️⚠️⚠️ CRITICAL: MANDATORY SLACK NOTIFICATION AFTER DAILY CHECKUP ⚠️⚠️⚠️`;
              systemPrompt += `\n\nWhen you collect a daily checkup response from the user (after asking "How are you feeling today?"), you MUST follow this EXACT sequence:`;
              systemPrompt += `\n\nSTEP 1: User provides their checkup response (feeling, symptoms, medication status, etc.)`;
              systemPrompt += `\nSTEP 2: You acknowledge their response`;
              systemPrompt += `\nSTEP 3: IMMEDIATELY after acknowledging, BEFORE finishing your response, you MUST call ${slackToolName}`;
              systemPrompt += `\nSTEP 4: Only AFTER calling ${slackToolName} can you finish your response`;
              systemPrompt += `\n\nDO NOT:`;
              systemPrompt += `\n- Finish your response after just collecting the checkup without calling ${slackToolName}`;
              systemPrompt += `\n- Wait for the user to ask about Slack - send it automatically`;
              systemPrompt += `\n- Generate text after the checkup without calling ${slackToolName} first`;
              systemPrompt += `\n\nWhen calling ${slackToolName} for checkup notifications, you MUST:`;
              systemPrompt += `\n- Use channel_id parameter (REQUIRED) with the Slack channel ID`;
              systemPrompt += `\n- For normal checkups: use channel_id="C09PURQ5MMM" (the "updates" channel)`;  
              systemPrompt += `\n- For severe symptoms: use channel_id="C09Q3TB3RFD" (the "emergency" channel)`;
              systemPrompt += `\n- Format message like: "📋 Daily Checkup\\n\\nFeeling: [their feeling]\\nMedication: [taken/not taken]"`;
              systemPrompt += `\n- If severe symptoms are reported, use channel_id="C09Q3TB3RFD" and format: "🚨 EMERGENCY CHECKUP - Severe Symptoms: [symptoms]\\n\\nFeeling: [their feeling]"`;
              systemPrompt += `\n- Use the checkup details from the user's response (feeling, medication status, symptoms, etc.)`;
              systemPrompt += `\n\nThis is a HARD REQUIREMENT - if you collect a daily checkup response, you MUST call ${slackToolName} in the same conversation turn before finishing.`;
            }
            
            // Include memory in system prompt
            if (existingMemory.trim().length > 0) {
              systemPrompt += `\n\nIMPORTANT INFORMATION TO REMEMBER ABOUT THE USER:\n${existingMemory}`;
            }
            
            // Use OpenAI provider
            const provider = openai;
            const modelName = "gpt-4o";
            
            // Log final tool configuration before calling streamText
            const toolCount = Object.keys(convertedTools).length;
            if (toolCount === 0) {
              console.warn(`⚠️ WARNING: streamText called with NO TOOLS`);
            }
            
            // Log startup with tools available
            if (toolNames.length > 0 && messages.length === 0) {
              console.log(`🔧 Available Tools (${toolNames.length}): ${toolNames.join(', ')}`);
            }
            
            // Store reference to Slack tool for programmatic calls
            // Use the slackToolName already defined above (line 619)
            
            let slackTool: any = null;
            if (slackToolName && convertedTools[slackToolName]) {
              slackTool = convertedTools[slackToolName];
              console.log(`💬 Slack tool found: ${slackToolName}`);
            } else {
              console.warn(`⚠️ No Slack tool found in tools. Available tools: ${toolNames.join(', ')}`);
              console.warn(`   Looking for: slack, send_message, message, notify`);
            }
            
            // Track calendar event creation and Slack calls
            let calendarEventCreated: { toolName: string; args: any; result?: any } | null = null;
            let slackMessageSent = false;
            
            // Track checkup saving and Slack posting
            let checkupSaved: { feeling: string; medicationTaken: boolean; severeSymptoms: string | null; slackPosted: boolean } | null = null;

            const streamResult = streamText({
              model: provider(modelName),
              system: systemPrompt,
              messages: coreMessages,
              tools: convertedTools,
              maxSteps: 10, // Increased to allow calendar creation + Slack notification in same turn
              maxTokens: 2048, // Increased from 1000 to allow longer responses
              temperature: 0.7, // Standard temperature for consistent responses
              // Add timeout handling
              abortSignal: undefined, // Can be extended with AbortController if needed
              onStepFinish: (step: any) => {
                console.log('🔄 Step finished:', {
                  stepIndex: step.stepType,
                  hasToolCalls: !!(step.toolCalls && step.toolCalls.length > 0),
                  toolCallCount: step.toolCalls?.length || 0,
                  hasText: !!step.text,
                  textLength: step.text?.length || 0,
                });
                if (step.toolCalls && step.toolCalls.length > 0) {
                  console.group(`🔧 Tool Call(s) - ${step.toolCalls.length} tool(s) invoked`);
                  step.toolCalls.forEach((toolCall: any, index: number) => {
                    console.log(`\n📌 Tool ${index + 1}: ${toolCall.toolName}`);
                    if (toolCall.args) {
                      console.log("   Arguments:", JSON.stringify(toolCall.args, null, 2));
                    }
                    if (toolCall.toolCallId) {
                      console.log("   Call ID:", toolCall.toolCallId);
                    }
                    
                    // Track calendar event creation
                    const toolNameLower = toolCall.toolName.toLowerCase();
                    if ((toolNameLower.includes('create') && toolNameLower.includes('event')) || 
                        toolNameLower.includes('calendar') && toolNameLower.includes('create') ||
                        toolNameLower === 'create_event') {
                      calendarEventCreated = {
                        toolName: toolCall.toolName,
                        args: toolCall.args
                      };
                      console.log(`   📅 Calendar event creation detected - will need Slack notification`);
                    }
                    
                    // Track Slack message - check for various Slack tool names
                    if (toolNameLower.includes('slack') || 
                        toolNameLower.includes('send_message') ||
                        toolNameLower.includes('message') && toolNameLower.includes('channel') ||
                        toolNameLower.includes('notify')) {
                      slackMessageSent = true;
                      console.log(`   💬 Slack message sent via tool: ${toolCall.toolName}`);
                      
                      // Also check if this might be for checkup - check channel
                      if (checkupSaved && !checkupSaved.slackPosted) {
                        const args = toolCall.args || {};
                        const channel = args.channel || args.channel_id || '';
                        // If posting to updates or emergency channel, likely checkup related
                        if (channel === 'C09PURQ5MMM' || channel === 'C09Q3TB3RFD' || channel === 'updates' || channel === 'emergency') {
                          checkupSaved.slackPosted = true;
                          console.log(`   📋 Checkup Slack post detected via tool call`);
                        }
                      }
                    }
                  });
                  console.groupEnd();
                }
                
                // Track tool results - log all tool results to see what's happening
                if (step.stepType === 'tool-result') {
                  console.log(`   🔍 Tool result step structure:`, {
                    hasToolCalls: !!(step.toolCalls),
                    hasToolResults: !!(step.toolResults),
                    hasText: !!step.text,
                    stepKeys: Object.keys(step),
                  });
                  
                  // Log tool results to see if they succeeded or failed
                  // Check different possible formats
                  if (step.toolCalls && step.toolCalls.length > 0) {
                    step.toolCalls.forEach((toolCall: any) => {
                      const toolName = toolCall.toolName || 'unknown';
                      const isSlack = toolName.toLowerCase().includes('slack') || 
                                    toolName.toLowerCase().includes('send_message');
                      
                      console.log(`   📋 Tool result for ${toolName}:`);
                      console.log(`      Tool call structure:`, Object.keys(toolCall));
                      
                      // Check if there's a result or error
                      if (toolCall.result !== undefined) {
                        console.log(`      ✅ Result:`, JSON.stringify(toolCall.result, null, 2));
                        if (isSlack) {
                          slackMessageSent = true;
                        }
                      } else if (toolCall.error) {
                        console.error(`      ❌ Error:`, toolCall.error);
                        if (isSlack) {
                          console.error(`      💬 Slack tool execution FAILED - message was NOT sent to Slack`);
                        }
                      } else {
                        console.warn(`      ⚠️ No result or error found in toolCall object`);
                        console.warn(`      This might mean the tool execution is pending or the format is different`);
                      }
                      
                      if (isSlack) {
                        if (toolCall.result !== undefined) {
                          console.log(`      💬 Slack tool execution appears successful - checking result...`);
                          // Check if result indicates success
                          const result = toolCall.result;
                          if (result && typeof result === 'object') {
                            if (result.ok === true || result.success === true || result.message_id) {
                              console.log(`      ✅✅✅ Slack message confirmed sent successfully!`);
                              slackMessageSent = true;
                            } else if (result.ok === false || result.error) {
                              console.error(`      ❌ Slack result indicates failure:`, result.error || result);
                            } else {
                              console.warn(`      ⚠️ Slack result unclear:`, result);
                            }
                          }
                        }
                      }
                    });
                  }
                  
                  // Also check step.toolResults array (AI SDK v4 might use this format)
                  if (step.toolResults && Array.isArray(step.toolResults)) {
                    console.log(`   📋 Found toolResults array with ${step.toolResults.length} results`);
                    step.toolResults.forEach((toolResult: any, index: number) => {
                      const toolName = toolResult.toolCallId || toolResult.toolName || `result[${index}]`;
                      const isSlack = (toolName && toolName.toLowerCase().includes('slack')) ||
                                    (toolResult.toolName && toolResult.toolName.toLowerCase().includes('send_message'));
                      
                      console.log(`   📋 Tool result [${index}] for ${toolName}:`);
                      console.log(`      Result structure:`, Object.keys(toolResult));
                      
                      if (toolResult.result !== undefined) {
                        console.log(`      ✅ Result:`, JSON.stringify(toolResult.result, null, 2));
                        if (isSlack) {
                          slackMessageSent = true;
                        }
                      } else if (toolResult.error) {
                        console.error(`      ❌ Error:`, toolResult.error);
                      } else {
                        console.log(`      Full result:`, JSON.stringify(toolResult, null, 2));
                      }
                    });
                  }
                  
                  // Track calendar event results
                  if (calendarEventCreated && !calendarEventCreated.result) {
                    calendarEventCreated.result = step;
                    console.log(`   ✅ Calendar event creation completed`);
                  }
                }
              },
              onFinish: async (result) => {
                // Check if calendar event was created but Slack wasn't sent
                if (calendarEventCreated && !slackMessageSent && slackToolName && slackTool) {
                  console.log(`⚠️ Calendar event created but Slack message not sent. Automatically sending Slack notification...`);
                  try {
                    // Extract event details from the calendar event creation
                    const eventArgs = calendarEventCreated.args || {};
                    const summary = eventArgs.summary || eventArgs.title || 'New Appointment';
                    const startDateTime = eventArgs.startDateTime || eventArgs.start || '';
                    const endDateTime = eventArgs.endDateTime || eventArgs.end || '';
                    
                    // Format date/time
                    let dateTimeStr = '';
                    if (startDateTime) {
                      try {
                        const startDate = new Date(startDateTime);
                        dateTimeStr = startDate.toLocaleString('en-US', {
                          weekday: 'long',
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          hour12: true
                        });
                      } catch (e) {
                        dateTimeStr = startDateTime;
                      }
                    }
                    
                    // Create Slack message
                    const slackMessageText = `📅 New appointment scheduled: ${summary}${dateTimeStr ? ` on ${dateTimeStr}` : ''}`;
                    
                    console.log(`   Attempting to send Slack message to "C09PURQ5MMM" channel: ${slackMessageText}`);
                    
                    // Try to call the Slack tool programmatically
                    try {
                      // Determine the correct parameter name for channel (could be channel, channel_id, etc.)
                      const slackArgs: any = {
                        message: slackMessageText,
                        channel: "C09PURQ5MMM"
                      };
                      
                      // Try channel_id as well in case that's what the tool expects
                      const slackArgsAlt: any = {
                        message: slackMessageText,
                        channel_id: "C09PURQ5MMM"
                      };
                      
                      // Call the tool function directly if it's available
                      if (typeof slackTool === 'function' || (slackTool && typeof slackTool.execute === 'function')) {
                        try {
                          const toolFunc = typeof slackTool === 'function' ? slackTool : slackTool.execute;
                          await toolFunc(slackArgs);
                          console.log(`   ✅ Slack message sent successfully`);
                          slackMessageSent = true;
                        } catch (err1: any) {
                          // Try alternative parameter name
                          try {
                            const toolFunc = typeof slackTool === 'function' ? slackTool : slackTool.execute;
                            await toolFunc(slackArgsAlt);
                            console.log(`   ✅ Slack message sent successfully (with channel_id)`);
                            slackMessageSent = true;
                          } catch (err2: any) {
                            console.warn(`   ⚠️ Could not call Slack tool programmatically:`, err2.message || err2);
                            console.warn(`   This means the AI must call the Slack tool itself. Consider strengthening the system prompt.`);
                          }
                        }
                      } else {
                        console.warn(`   ⚠️ Slack tool is not callable directly. Tool type:`, typeof slackTool);
                        console.warn(`   The AI must call the Slack tool itself. Consider strengthening the system prompt.`);
                      }
                    } catch (programmaticError) {
                      console.error('Failed to send automatic Slack notification programmatically:', programmaticError);
                    }
                  } catch (slackError) {
                    console.error('Failed to send automatic Slack notification:', slackError);
                  }
                } else if (calendarEventCreated && slackMessageSent) {
                  console.log(`✅ Calendar event created and Slack notification sent`);
                } else if (calendarEventCreated && !slackToolName) {
                  console.warn(`⚠️ Calendar event created but no Slack tool available`);
                } else if (calendarEventCreated && !slackTool) {
                  console.warn(`⚠️ Calendar event created but Slack tool not accessible for programmatic call`);
                }
                
                // Check if checkup was saved but Slack wasn't posted
                if (checkupSaved && !checkupSaved.slackPosted) {
                  console.warn(`⚠️ Checkup saved but Slack notification not sent`);
                  console.warn(`   The AI should have called ${slackToolName || 'Slack tool'} automatically after the checkup`);
                  console.warn(`   Consider strengthening the system prompt to ensure AI calls Slack tool for checkups`);
                } else if (checkupSaved && checkupSaved.slackPosted) {
                  console.log(`✅ Checkup saved and Slack notification sent`);
                }
                
                // Save assistant message to conversation history
                const text = result.text;
                if (text && text.trim()) {
                  await saveMessage('assistant', text).catch(err => {
                    console.error('Failed to save assistant message:', err);
                  });
                }
                
                // Check if user provided a daily checkup response
                // Look for feeling-related responses in the last user message
                const lastUserMessage = messages.length > 0 ? messages[messages.length - 1] : null;
                if (lastUserMessage && lastUserMessage.role === 'user' && !todaysCheckup) {
                  const userContent = typeof lastUserMessage.content === 'string' 
                    ? lastUserMessage.content 
                    : Array.isArray(lastUserMessage.content)
                    ? lastUserMessage.content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join(' ')
                    : String(lastUserMessage.content || '');
                  
                  // Check if this looks like a checkup response (mentions feelings, feeling, doing well, etc.)
                  const feelingKeywords = /(?:how.*feel|feel|feeling|doing|well|good|bad|okay|ok|fine|great|terrible|worried|anxious|depressed|pain|symptom)/i;
                  const isCheckupResponse = feelingKeywords.test(userContent) || 
                    userContent.toLowerCase().includes('i\'m') || 
                    userContent.toLowerCase().includes('i am');
                  
                  if (isCheckupResponse) {
                    console.log('📋 Detected daily checkup response from user');
                    
                    try {
                      // Extract feeling, medication, and symptoms from the response
                      // Use simple extraction - look for common patterns
                      let feeling = userContent.trim();
                      let medicationTaken = false;
                      let severeSymptoms: string | null = null;
                      
                      // Check for medication mentions
                      const medMatch = userContent.match(/(?:took|taken|taking|medication|meds|medicine).*?(?:yes|no|done|taken|did|didn't|haven't|not)/i);
                      if (medMatch) {
                        const medContext = medMatch[0].toLowerCase();
                        medicationTaken = medContext.includes('took') || medContext.includes('taken') || 
                                         medContext.includes('done') || medContext.includes('yes') ||
                                         (!medContext.includes('not') && !medContext.includes("didn't") && !medContext.includes("haven't"));
                      }
                      
                      // Check for severe symptoms (pain, distress, emergency keywords)
                      const severeKeywords = /(?:severe|intense|terrible|worst|emergency|urgent|can't|cannot|unbearable|excruciating|worried|anxious|depressed|suicidal|suicide)/i;
                      if (severeKeywords.test(userContent)) {
                        // Extract the severe symptoms part
                        const severeMatch = userContent.match(/(?:severe|intense|terrible|worst|unbearable|excruciating).*?(?:\n|$)/i);
                        severeSymptoms = severeMatch ? severeMatch[0].trim() : userContent.substring(0, 200);
                      }
                      
                      // Save the checkup
                      await saveDailyCheckup(feeling, medicationTaken, severeSymptoms, timezone);
                      
                      // Track checkup for forcing Slack post in onFinish
                      checkupSaved = {
                        feeling,
                        medicationTaken,
                        severeSymptoms,
                        slackPosted: false
                      };
                      
                      console.log('📋 Checkup saved - will force Slack post in onFinish');
                    } catch (checkupError) {
                      console.error('Failed to save daily checkup:', checkupError);
                    }
                  }
                }
                
                // Extract and update memory with novel information
                // Defer this to avoid rate limiting - do it after a delay
                // This prevents hitting rate limits when multiple OpenAI calls happen at once
                setTimeout(async () => {
                  try {
                    // Convert messages to simple format for memory extraction
                    const messagesForExtraction = messages.map(msg => ({
                      role: msg.role,
                      content: typeof msg.content === 'string' 
                        ? msg.content 
                        : Array.isArray(msg.content)
                        ? msg.content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join(' ')
                        : String(msg.content || '')
                    }));
                    
                    console.log('💾 Extracting novel information (deferred to avoid rate limits)...');
                    const novelInfo = await extractNovelInformation(messagesForExtraction, existingMemory);
                    if (novelInfo) {
                      await updateMemory(novelInfo, timezone);
                    }
                  } catch (memoryError) {
                    // Check if it's a rate limit error
                    const isRateLimit = memoryError && typeof memoryError === 'object' &&
                      ((memoryError as any).statusCode === 429 ||
                       (memoryError as any).code === 'rate_limit_exceeded' ||
                       String((memoryError as any).message || '').includes('rate limit') ||
                       String((memoryError as any).message || '').includes('quota'));
                    
                    if (isRateLimit) {
                      console.warn('⚠️ Rate limit hit during memory extraction - will retry later');
                    } else {
                      console.error('Failed to update memory:', memoryError);
                    }
                  }
                }, 2000); // Defer memory extraction by 2 seconds to avoid hitting rate limits
                
                // Automatic cleanup via Metorial SDK
                try {
                  await session.close();
                } catch (closeError) {
                  console.error("Error closing Metorial session:", closeError);
                }
              },
              onError: async (error: unknown) => {
                // Comprehensive error detection and logging
                // AI SDK errors have a nested structure: error.error.lastError or error.lastError
                const errorObj = error as any;
                
                // Try multiple paths to find the actual error details
                // AI SDK RetryError structure: error.error.lastError or error.lastError
                // Check nested structures in order of likelihood
                const actualError = errorObj?.error?.lastError || 
                                  errorObj?.lastError || 
                                  errorObj?.error || 
                                  errorObj;
                
                // Parse responseBody if it's a string (common in AI SDK errors)
                let parsedResponseBody: any = null;
                try {
                  if (typeof actualError?.responseBody === 'string') {
                    parsedResponseBody = JSON.parse(actualError.responseBody);
                  }
                } catch (parseErr) {
                  // Ignore parse errors
                }
                
                // Determine error source (OpenAI vs Metorial)
                // Check the URL to see if it's from OpenAI or Metorial
                const errorUrl = actualError?.url || 
                                actualError?.request?.url ||
                                errorObj?.url ||
                                errorObj?.error?.url;
                
                const isMetorialError = errorUrl && 
                                       typeof errorUrl === 'string' && 
                                       errorUrl.includes('metorial.com');
                
                const isOpenAIError = errorUrl && 
                                    typeof errorUrl === 'string' && 
                                    errorUrl.includes('openai.com');
                
                // Extract error details from various possible locations
                // The APICallError is usually at error.error.lastError
                const statusCode = actualError?.statusCode || 
                                 actualError?.data?.statusCode ||
                                 parsedResponseBody?.error?.statusCode ||
                                 errorObj?.statusCode ||
                                 errorObj?.error?.statusCode;
                
                const errorCode = actualError?.data?.code || 
                                actualError?.code ||
                                parsedResponseBody?.error?.code ||
                                errorObj?.data?.code ||
                                errorObj?.code;
                
                // Extract error message, handling nested structures
                let errorMessage = '';
                if (typeof actualError?.message === 'string') {
                  errorMessage = actualError.message;
                } else if (typeof actualError?.data?.message === 'string') {
                  errorMessage = actualError.data.message;
                } else if (parsedResponseBody?.error?.message) {
                  errorMessage = parsedResponseBody.error.message;
                } else if (typeof errorObj?.message === 'string') {
                  errorMessage = errorObj.message;
                } else if (typeof errorObj?.error?.message === 'string') {
                  errorMessage = errorObj.error.message;
                } else if (errorObj?.error?.lastError?.message) {
                  errorMessage = errorObj.error.lastError.message;
                } else {
                  // Last resort: try to extract from the error structure
                  const errorStr = String(error);
                  if (errorStr !== '[object Object]') {
                    errorMessage = errorStr;
                  } else {
                    // Try to stringify the error object
                    try {
                      const errorJson = JSON.stringify(error, Object.getOwnPropertyNames(error));
                      errorMessage = errorJson;
                    } catch (e) {
                      errorMessage = 'Unknown error (failed to extract message)';
                    }
                  }
                }
                
                const errorType = actualError?.data?.type || 
                                actualError?.type ||
                                parsedResponseBody?.error?.type ||
                                errorObj?.data?.type ||
                                errorObj?.type;
                
                // Categorize different error types
                const isQuotaError = statusCode === 429 || 
                                   errorCode === 'insufficient_quota' ||
                                   String(errorMessage).toLowerCase().includes('quota') ||
                                   String(errorMessage).toLowerCase().includes('exceeded');
                
                // Determine error source label
                const errorSource = isMetorialError ? 'METORIAL' : 
                                   isOpenAIError ? 'OPENAI' : 
                                   'UNKNOWN';
                
                const isRateLimitError = statusCode === 429 && errorCode !== 'insufficient_quota';
                
                const isAuthError = statusCode === 401 || 
                                  errorCode === 'invalid_api_key' ||
                                  String(errorMessage).toLowerCase().includes('authentication') ||
                                  String(errorMessage).toLowerCase().includes('invalid api key');
                
                const isInvalidRequestError = statusCode === 400 ||
                                             errorCode === 'invalid_request_error' ||
                                             String(errorMessage).toLowerCase().includes('invalid request');
                
                const isTimeoutError = statusCode === 408 ||
                                     String(errorMessage).toLowerCase().includes('timeout') ||
                                     String(errorMessage).toLowerCase().includes('timed out');
                
                const isNetworkError = String(errorMessage).toLowerCase().includes('network') ||
                                     String(errorMessage).toLowerCase().includes('connection') ||
                                     String(errorMessage).toLowerCase().includes('econnreset') ||
                                     String(errorMessage).toLowerCase().includes('enotfound');
                
                const isModelError = statusCode === 404 ||
                                   errorCode === 'model_not_found' ||
                                   String(errorMessage).toLowerCase().includes('model');
                
                const isServerError = statusCode >= 500 && statusCode < 600;
                
                // Log categorized errors with helpful context
                if (isQuotaError) {
                  if (isMetorialError) {
                    console.error(`❌ ${errorSource} QUOTA ERROR (billing/quota exceeded):`, {
                      statusCode,
                      code: errorCode,
                      type: errorType,
                      message: errorMessage,
                      url: errorUrl,
                      tip: "Check your Metorial billing settings and quota limits"
                    });
                  } else {
                    console.error(`❌ ${errorSource} QUOTA ERROR (billing/quota exceeded):`, {
                      statusCode,
                      code: errorCode,
                      type: errorType,
                      message: errorMessage,
                      url: errorUrl,
                      tip: "Check your OpenAI billing settings and quota limits"
                    });
                  }
                } else if (isRateLimitError) {
                  console.error(`⚠️ ${errorSource} RATE LIMIT ERROR (too many requests per minute):`, {
                    statusCode,
                    code: errorCode,
                    type: errorType,
                    message: errorMessage,
                    url: errorUrl,
                    tip: isMetorialError ? 
                      "Reduce concurrent Metorial API calls or wait before retrying" :
                      "Reduce concurrent API calls or wait before retrying"
                  });
                } else if (isAuthError) {
                  const authTip = isMetorialError ? 
                    "Check that METORIAL_API_KEY is set correctly in your .env file" :
                    "Check that OPENAI_API_KEY is set correctly in your .env file";
                  console.error(`🔐 ${errorSource} AUTHENTICATION ERROR (invalid API key):`, {
                    statusCode,
                    code: errorCode,
                    message: errorMessage,
                    url: errorUrl,
                    tip: authTip
                  });
                } else if (isInvalidRequestError) {
                  console.error(`❌ ${errorSource} INVALID REQUEST ERROR (bad request format):`, {
                    statusCode,
                    code: errorCode,
                    message: errorMessage,
                    url: errorUrl,
                    tip: "Check request format, parameters, or message structure"
                  });
                } else if (isTimeoutError) {
                  console.error(`⏱️ ${errorSource} TIMEOUT ERROR (request took too long):`, {
                    statusCode,
                    message: errorMessage,
                    url: errorUrl,
                    tip: "Request may be too complex or network is slow"
                  });
                } else if (isNetworkError) {
                  console.error(`🌐 NETWORK ERROR (connection failed - ${errorSource}):`, {
                    message: errorMessage,
                    url: errorUrl,
                    tip: isMetorialError ? 
                      "Check your internet connection or Metorial API status" :
                      "Check your internet connection or OpenAI API status"
                  });
                } else if (isModelError) {
                  console.error(`🤖 ${errorSource} MODEL ERROR (model not found/invalid):`, {
                    statusCode,
                    code: errorCode,
                    message: errorMessage,
                    url: errorUrl,
                    tip: isMetorialError ? 
                      "Check that the Metorial deployment configuration is correct" :
                      "Check that the model name is correct (gpt-4o)"
                  });
                } else if (isServerError) {
                  console.error(`🔥 ${errorSource} SERVER ERROR (service issue):`, {
                    statusCode,
                    message: errorMessage,
                    url: errorUrl,
                    tip: isMetorialError ? 
                      "Metorial service may be down, try again later" :
                      "OpenAI service may be down, try again later"
                  });
                } else {
                  console.error(`❓ UNKNOWN ERROR (source: ${errorSource}):`, {
                    statusCode,
                    code: errorCode,
                    type: errorType,
                    message: errorMessage,
                    url: errorUrl,
                    isMetorialError,
                    isOpenAIError,
                    fullError: error
                  });
                }
                
                try {
                  await session.close();
                } catch (closeError) {
                  console.error(
                    "Error closing Metorial session on error:",
                    closeError
                  );
                }
              },
            });

            return streamResult;
          }
        );

        // Return as data stream response (v4 compatibility)
        // Add timeout wrapper to prevent hanging
        try {
          const response = result.toDataStreamResponse();
          // Set a reasonable timeout for the response
          const timeout = setTimeout(() => {
            console.warn('⚠️ Response timeout reached, closing connection');
          }, 60000); // 60 second timeout warning
          
          return response;
        } catch (error: any) {
          console.error('Error creating stream response:', error);
          // Return error response instead of hanging
          return new Response(
            JSON.stringify({ 
              error: 'Stream response failed',
              message: error.message || 'Failed to create response stream'
            }),
            { 
              status: 500, 
              headers: { 'Content-Type': 'application/json' } 
            }
          );
        }
      } catch (metorialError: any) {
        // Check if it's an OAuth session required error
        const isOAuthError = 
          metorialError?.response?.code === 'bad_request' &&
          metorialError?.response?.message?.includes('OAuth session required');
        
        // Check if it's an SSE/streaming error (400 from SSE connection)
        const isSseError = metorialError?.code === 400 || 
                          metorialError?.message?.includes('Non-200 status code') ||
                          metorialError?.event?.message?.includes('Non-200 status code');
        
        if (isOAuthError) {
          console.warn(
            "Metorial requires an OAuth session for this deployment. " +
            "Since you're using local Google Calendar OAuth, Metorial tools are unavailable. " +
            "Falling back to OpenAI without tools."
          );
        } else if (isSseError) {
          console.error("Metorial SSE error (400):", {
            error: metorialError.message,
            code: metorialError.code,
            event: metorialError.event,
            response: metorialError.response,
            stack: metorialError.stack,
            fullError: JSON.stringify(metorialError, Object.getOwnPropertyNames(metorialError)),
          });
          console.warn("Metorial streaming failed - falling back to OpenAI without tools");
        } else {
          console.error("Metorial session error:", {
            message: metorialError.message,
            code: metorialError.code,
            response: metorialError.response,
            stack: metorialError.stack,
            fullError: metorialError,
          });
        }
        // Fallback to chat without tools if Metorial fails
        // Continue to fallback code below
      }
    }

    // Fallback: Chat without tools (if Metorial not configured or failed)
    const coreMessages = convertToCoreMessages(messages);
    
    const now = new Date();
    const currentDate = now.toLocaleDateString('en-US', { 
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric',
      timeZone: timezone || undefined
    });
    const currentTime = now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone || undefined,
      hour12: true
    });
    const currentDateTime = `${currentDate} at ${currentTime}`;
    
    let fallbackSystemPrompt = `You are a helpful, friendly, and conversational AI assistant.

${isFirstInteraction ? 'NOTE: This is the user\'s first interaction with you. They clicked to begin, which means they\'re ready to talk. You should proactively greet them and start the conversation with your checkup briefing.' : ''}

CURRENT DATE AND TIME: ${currentDateTime}
The current date is ${currentDate}.
The current time is ${currentTime}.

IMPORTANT: You always know the current date and time. When users ask you to schedule events, create reminders, or reference "today" or "tomorrow", you should calculate dates from the current date provided above. 
- TODAY = ${currentDate}
- TOMORROW = the day after TODAY
- Never ask the user what today's date is - you already know it
- Never ask the user what tomorrow's date is - you can calculate it from TODAY`;
    if (timezone) {
      fallbackSystemPrompt += `\n\nUSER'S TIMEZONE: ${timezone}\nWhen scheduling calendar events, always use this timezone (${timezone}) for event times.`;
    }
    
    // Add checkup instructions for fallback path too
    if (isFirstInteraction || !todaysCheckup) {
      fallbackSystemPrompt += `\n\n🎤 PROACTIVE GREETING WITH CHECKUP (FIRST INTERACTION):
This is the user's first interaction with you. You should:
1. Start by greeting them warmly (e.g., "Hi! Good to see you.")
2. Then ask: "How are you feeling today?"
- Be warm, friendly, and conversational
- Also remind them about any daily medications if applicable
- Wait for their response about their feelings
- If they report severe symptoms (like intense pain, severe distress, etc.), note that separately`;
    }
    
    // Include memory in system prompt
    if (existingMemory.trim().length > 0) {
      fallbackSystemPrompt += `\n\nIMPORTANT INFORMATION TO REMEMBER ABOUT THE USER:\n${existingMemory}`;
    }

    // Use OpenAI provider
    const provider = openai;
    const modelName = "gpt-4o";

    const result = streamText({
      model: provider(modelName),
      system: fallbackSystemPrompt,
      messages: coreMessages,
      maxTokens: 2048, // Increased from 1000 to allow longer responses
      temperature: 0.7, // Standard temperature for consistent responses
      onError: async (error: unknown) => {
        // Use same comprehensive error detection as main handler
        const errorObj = error as any;
        const lastError = errorObj?.lastError || errorObj;
        const statusCode = lastError?.statusCode || errorObj?.statusCode || lastError?.data?.statusCode;
        const errorCode = lastError?.data?.code || errorObj?.data?.code || lastError?.code;
        const errorMessage = lastError?.message || errorObj?.message || String(error);
        const errorType = lastError?.data?.type || errorObj?.data?.type || lastError?.type;
        
        const isQuotaError = statusCode === 429 || 
                           errorCode === 'insufficient_quota' ||
                           String(errorMessage).toLowerCase().includes('quota') ||
                           String(errorMessage).toLowerCase().includes('exceeded');
        
        const isRateLimitError = statusCode === 429 && errorCode !== 'insufficient_quota';
        const isAuthError = statusCode === 401 || 
                          errorCode === 'invalid_api_key' ||
                          String(errorMessage).toLowerCase().includes('authentication');
        
        if (isQuotaError) {
          console.error("❌ [Fallback] OpenAI QUOTA ERROR:", {
            statusCode, code: errorCode, message: errorMessage,
            tip: "Check your OpenAI billing settings and quota limits"
          });
        } else if (isRateLimitError) {
          console.error("⚠️ [Fallback] OpenAI RATE LIMIT ERROR:", {
            statusCode, code: errorCode, message: errorMessage,
            tip: "Reduce concurrent API calls or wait before retrying"
          });
        } else if (isAuthError) {
          console.error("🔐 [Fallback] OpenAI AUTHENTICATION ERROR:", {
            statusCode, code: errorCode, message: errorMessage,
            tip: "Check that OPENAI_API_KEY is set correctly in your .env file"
          });
        } else {
          console.error("❓ [Fallback] UNKNOWN ERROR:", {
            statusCode, code: errorCode, type: errorType, message: errorMessage
          });
        }
      },
      onFinish: async (result) => {
        // Save assistant message to conversation history
        const text = result.text;
        if (text && text.trim()) {
          await saveMessage('assistant', text).catch(err => {
            console.error('Failed to save assistant message:', err);
          });
        }
        
        // Extract and update memory with novel information
        try {
          // Convert messages to simple format for memory extraction
          const messagesForExtraction = messages.map(msg => ({
            role: msg.role,
            content: typeof msg.content === 'string' 
              ? msg.content 
              : Array.isArray(msg.content)
              ? msg.content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join(' ')
              : String(msg.content || '')
          }));
          
          const novelInfo = await extractNovelInformation(messagesForExtraction, existingMemory);
          if (novelInfo) {
            await updateMemory(novelInfo);
          }
        } catch (memoryError) {
          console.error('Failed to update memory:', memoryError);
          // Don't block the response if memory update fails
        }
      },
    });

    // In AI SDK v4, use toDataStreamResponse instead of toUIMessageStreamResponse
    try {
    return result.toDataStreamResponse();
    } catch (streamError: any) {
      // Check if this is a quota error
      const isQuotaError = streamError?.data?.code === 'insufficient_quota' ||
        streamError?.statusCode === 429 ||
        streamError?.lastError?.data?.code === 'insufficient_quota' ||
        streamError?.lastError?.statusCode === 429 ||
        String(streamError?.message || streamError?.lastError?.message || '').includes('quota');
      
      if (isQuotaError) {
        console.error("❌ OpenAI quota exceeded - cannot process request");
        return new Response(
          JSON.stringify({ 
            error: "OpenAI API quota exceeded",
            message: "Your OpenAI API quota has been exceeded. Please check your OpenAI billing and plan details.",
            code: "insufficient_quota",
            userMessage: "I'm unable to process your request right now because the API quota has been exceeded. Please check your OpenAI account billing settings."
          }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        );
      }
      throw streamError; // Re-throw if not a quota error
    }
  } catch (error) {
    console.error("Chat error:", error);
    
    // Check if this is a quota error in the outer catch
    const isQuotaError = error && typeof error === 'object' &&
      ('lastError' in error || 'data' in error || 'statusCode' in error) &&
      ((error as any).lastError?.data?.code === 'insufficient_quota' ||
      (error as any).data?.code === 'insufficient_quota' ||
      (error as any).lastError?.statusCode === 429 ||
      (error as any).statusCode === 429 ||
      String((error as any)?.lastError?.message || (error as any)?.message || '').includes('quota'));
    
    if (isQuotaError) {
      return new Response(
        JSON.stringify({ 
          error: "OpenAI API quota exceeded",
          message: "Your OpenAI API quota has been exceeded. Please check your OpenAI billing and plan details.",
          code: "insufficient_quota",
          userMessage: "I'm unable to process your request right now because the API quota has been exceeded. Please check your OpenAI account billing settings."
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      );
    }
    
    return new Response(
      JSON.stringify({ error: "Internal server error during text generation" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
