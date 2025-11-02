import { openai } from "@ai-sdk/openai";
import { streamText, convertToCoreMessages, jsonSchema } from "ai";
import { metorialAiSdk } from "@metorial/ai-sdk/v4";
import { getMetorial } from "@/lib/metorial";
import { saveMessage } from "@/lib/conversation-history";
import { loadMemory, extractNovelInformation, updateMemory } from "@/lib/memory";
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
    console.log('🌍 Timezone received from client:', timezone || 'NOT PROVIDED');

    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: "Messages array is required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // Save the latest user message to conversation history
    const lastMessage = messages[messages.length - 1];
    if (lastMessage && lastMessage.role === 'user' && typeof lastMessage.content === 'string') {
      await saveMessage('user', lastMessage.content).catch(err => {
        console.error('Failed to save user message:', err);
      });
    }

    // Load existing memory for system prompt
    const existingMemory = await loadMemory().catch(err => {
      console.error('Failed to load memory:', err);
      return '';
    });

    // Check if Metorial is configured
    const serverDeploymentId = process.env.METORIAL_SERVER_DEPLOYMENT_ID;
    const hasMetorialConfig =
      process.env.METORIAL_API_KEY && serverDeploymentId;

    // If Metorial is configured, use it with tools
    if (hasMetorialConfig) {
      const serverDeployments = serverDeploymentId!
        .split(",")
        .map((id) => id.trim());

      try {
        // Try to get or create a Metorial OAuth session from Google tokens
        const { cookies } = await import("next/headers");
        const cookieStore = await cookies();

        const metorial = getMetorial();
        
        // Validate OAuth session if it exists
        let metorialSessionId: string | undefined = cookieStore.get("metorial_session_id")?.value;
        if (metorialSessionId) {
          try {
            // Validate the OAuth session exists and is valid
            await metorial.oauth.sessions.get(metorialSessionId);
            console.log('✅ OAuth session validated:', metorialSessionId);
          } catch (oauthErr) {
            console.warn('⚠️ OAuth session invalid or expired, continuing without OAuth:', oauthErr);
            metorialSessionId = undefined;
          }
        }
        
        // Build options for withProviderSession
        // Always use consistent object format for all deployments
        // Only attach OAuth session to deployments that need it
        let sessionDeployments: any[] = serverDeployments.map((id: string) => ({
          serverDeploymentId: id,
        }));
        
        if (metorialSessionId) {
          // Check which deployments need OAuth by fetching their configs
          sessionDeployments = await Promise.all(serverDeployments.map(async (deploymentId: string) => {
            try {
              const deployment = await metorial.servers.deployments.get(deploymentId);
              // Only attach oauthSessionId if this deployment has an OAuth connection configured
              if (deployment.oauthConnection) {
                console.log(`✅ Attaching OAuth session to deployment: ${deploymentId}`);
                return {
                  serverDeploymentId: deploymentId,
                  oauthSessionId: metorialSessionId,
                };
              }
              // Always return object format, even without OAuth
              console.log(`ℹ️ Deployment ${deploymentId} does not require OAuth`);
              return {
                serverDeploymentId: deploymentId,
              };
            } catch (err) {
              // If we can't fetch deployment, still return object format
              console.warn(`⚠️ Could not fetch deployment config for ${deploymentId}:`, err);
              return {
                serverDeploymentId: deploymentId,
              };
            }
          }));
        }

        // Validate session options before passing to Metorial
        if (!sessionDeployments || sessionDeployments.length === 0) {
          throw new Error('No valid server deployments configured');
        }

        const sessionOptions: any = {
          serverDeployments: sessionDeployments,
          streaming: true, // Required for streaming with tool calls
        };

        // Log detailed session options for debugging
        console.log('🔧 Metorial session options:', {
          deploymentCount: sessionDeployments.length,
          deployments: sessionDeployments.map((d: any) => 
            ({ id: d.serverDeploymentId, hasOAuth: !!d.oauthSessionId })
          ),
          hasOAuthSession: !!metorialSessionId,
        });
        console.log('🔍 Full session options structure:', JSON.stringify(sessionOptions, null, 2));

        console.log('🚀 Attempting to establish Metorial session with streaming...');
        const result = await metorial.withProviderSession(
          metorialAiSdk,
          sessionOptions,
          async ({ tools, session }) => {
            console.log('✅ Metorial session established successfully');
            // Log tools received from Metorial
            console.log(`🔧 Metorial provided ${Object.keys(tools || {}).length} tool(s)`);
            if (tools && Object.keys(tools).length > 0) {
              console.log(`   Tool names: ${Object.keys(tools).join(', ')}`);
              // Log first tool's details for debugging
              const firstToolName = Object.keys(tools)[0];
              const firstTool = tools[firstToolName];
              console.log(`   First tool "${firstToolName}" details:`, {
                hasDescription: !!firstTool?.description,
                hasParameters: !!(firstTool as any)?.parameters,
                descriptionLength: firstTool?.description?.length || 0,
              });
            } else {
              console.warn(`⚠️ No tools received from Metorial!`);
            }
            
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
            if (toolNames.length > 0) {
              console.log(
                `\n${"=".repeat(60)}\n` +
                `🔧 Available Tools (${toolNames.length}):\n` +
                `${toolNames.map((name, i) => `   ${i + 1}. ${name}`).join("\n")}\n` +
                `${"=".repeat(60)}\n`
              );
              console.log(`✅ Tools are configured and will be passed to AI model`);
              
              // Identify calendar-related tools
              const calendarTools = toolNames.filter(name => 
                name.toLowerCase().includes('calendar') || 
                name.toLowerCase().includes('event') || 
                name.toLowerCase().includes('schedule') ||
                name.toLowerCase().includes('availability')
              );
              if (calendarTools.length > 0) {
                console.log(`📅 Calendar-related tools found: ${calendarTools.join(', ')}`);
                // Log first calendar tool's description
                const firstCalendarTool = calendarTools[0];
                const toolDetails = convertedTools[firstCalendarTool];
                console.log(`   Description: "${toolDetails?.description || 'NO DESCRIPTION FOUND'}"`);
              } else {
                console.log(`⚠️ WARNING: No calendar-related tools found!`);
              }
            } else {
              console.warn(`\n${"=".repeat(60)}`);
              console.warn(`⚠️ WARNING: No tools available after conversion!`);
              console.warn(`   Original tools from Metorial: ${Object.keys(tools || {}).length}`);
              console.warn(`   Converted tools: ${toolNames.length}`);
              console.warn(`   This means the AI cannot use calendar tools.`);
              console.warn(`${"=".repeat(60)}\n`);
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
              
              systemPrompt += `\n\nCRITICAL BEHAVIOR RULES:`;
              systemPrompt += `\n1. NEVER say "I'll check your schedule" - instead, IMMEDIATELY call the calendar tool.`;
              systemPrompt += `\n2. If the user asks about availability or wants to schedule something, call the tool NOW without asking for permission.`;
              systemPrompt += `\n3. You MUST use the tools to perform actions, not just discuss what you might do.`;
              systemPrompt += `\n4. When the user mentions calendar, scheduling, appointments, or availability, that is your cue to use the calendar tools immediately.`;
              systemPrompt += `\n5. After calling a calendar tool and receiving results, you MUST provide a summary of what you found - never finish without explaining the results to the user.`;
              systemPrompt += `\n6. If a tool call returns no results or an error, acknowledge this to the user rather than finishing silently.`;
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
            console.log(`🎯 Calling streamText with ${toolCount} tool(s) available`);
            if (toolCount === 0) {
              console.warn(`⚠️ WARNING: streamText called with NO TOOLS - AI cannot use calendar tools!`);
            }
            
            console.log('🎬 About to call streamText with:', {
              model: modelName,
              hasSystemPrompt: !!systemPrompt,
              systemPromptLength: systemPrompt.length,
              messageCount: coreMessages.length,
              toolCount: Object.keys(convertedTools).length,
              maxSteps: 5,
              maxTokens: 2048,
            });
            
            const streamResult = streamText({
              model: provider(modelName),
              system: systemPrompt,
              messages: coreMessages,
              tools: convertedTools,
              maxSteps: 5, // Allow more steps for tool usage - 5 should be enough for calendar check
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
                  });
                  console.groupEnd();
                }
              },
              onFinish: async (result) => {
                console.log('✅ Stream finished:', {
                  hasText: !!result.text,
                  textLength: result.text?.length || 0,
                  textPreview: result.text?.substring(0, 100) || '',
                  stepCount: result.steps?.length || 0,
                });
                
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
                
                // Automatic cleanup via Metorial SDK
                try {
                  await session.close();
                } catch (closeError) {
                  console.error("Error closing Metorial session:", closeError);
                }
              },
              onError: async (error: unknown) => {
                console.error("Stream error:", error);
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
    return result.toDataStreamResponse();
  } catch (error) {
    console.error("Chat error:", error);
    return new Response(
      JSON.stringify({ error: "Internal server error during text generation" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
