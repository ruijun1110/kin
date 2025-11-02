import { openai } from "@ai-sdk/openai";
import { streamText, convertToCoreMessages, jsonSchema } from "ai";
import { metorialAiSdk } from "@metorial/ai-sdk";
import { getMetorial } from "@/lib/metorial";
import { NextRequest } from "next/server";

export const maxDuration = 60; // Increased for tool execution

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

    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: "Messages array is required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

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
        let metorialSessionId = cookieStore.get("metorial_session_id")?.value;

        const metorial = getMetorial();
        
        // Build options for withProviderSession
        // Only attach OAuth session to deployments that need it
        let sessionDeployments: any[] = serverDeployments;
        
        if (metorialSessionId) {
          // Check which deployments need OAuth by fetching their configs
          sessionDeployments = await Promise.all(serverDeployments.map(async (deploymentId: string) => {
            try {
              const deployment = await metorial.servers.deployments.get(deploymentId);
              // Only attach oauthSessionId if this deployment has an OAuth connection configured
              if (deployment.oauthConnection) {
                return {
                  serverDeploymentId: deploymentId,
                  oauthSessionId: metorialSessionId,
                };
              }
              return deploymentId;
            } catch (err) {
              // If we can't fetch deployment, just return the ID without OAuth
              return deploymentId;
            }
          }));
        }

        const sessionOptions: any = {
          serverDeployments: sessionDeployments,
          streaming: true, // Required for streaming with tool calls
        };

        const result = await metorial.withProviderSession(
          metorialAiSdk,
          sessionOptions,
          async ({ tools, session }) => {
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

                  convertedTools[toolName] = {
                    ...toolObj,
                    inputSchema: newSchema,
                    // AI SDK v4's prepareToolsAndToolChoice accesses tools[toolName].parameters
                    parameters: newSchema,
                  };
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
            }

            // Build system prompt with timezone context if available
            let systemPrompt = "You are a helpful, friendly, and conversational AI assistant.";
            if (timezone) {
              systemPrompt += `\n\nIMPORTANT: The user's timezone is ${timezone}. When scheduling calendar events, always use this timezone for event times.`;
            }
            
            const streamResult = streamText({
              model: openai("gpt-4o"),
              system: systemPrompt,
              messages: coreMessages,
              tools: convertedTools,
              maxSteps: 5, // Enable multi-step tool calling (AI SDK v4 uses maxSteps instead of stopWhen)
              maxTokens: 1000,
              onStepFinish: (step: any) => {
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
              onFinish: async () => {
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
        return result.toDataStreamResponse();
      } catch (metorialError: any) {
        // Check if it's an OAuth session required error
        const isOAuthError = 
          metorialError?.response?.code === 'bad_request' &&
          metorialError?.response?.message?.includes('OAuth session required');
        
        if (isOAuthError) {
          console.warn(
            "Metorial requires an OAuth session for this deployment. " +
            "Since you're using local Google Calendar OAuth, Metorial tools are unavailable. " +
            "Falling back to OpenAI without tools."
          );
        } else {
          console.error("Metorial session error:", metorialError);
        }
        // Fallback to chat without tools if Metorial fails
        // Continue to fallback code below
      }
    }

    // Fallback: Chat without tools (if Metorial not configured or failed)
    const coreMessages = convertToCoreMessages(messages);
    
    let fallbackSystemPrompt = "You are a helpful, friendly, and conversational AI assistant.";
    if (timezone) {
      fallbackSystemPrompt += `\n\nIMPORTANT: The user's timezone is ${timezone}. When scheduling calendar events, always use this timezone for event times.`;
    }

    const result = streamText({
      model: openai("gpt-4o"),
      system: fallbackSystemPrompt,
      messages: coreMessages,
      maxTokens: 1000,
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
