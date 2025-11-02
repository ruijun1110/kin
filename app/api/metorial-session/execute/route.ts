import { NextRequest } from "next/server";
import { getMetorial } from "@/lib/metorial";
import { createOpenAICompatibleMcpSdk } from "@metorial/openai-compatible";

/**
 * GET /api/metorial-session/execute
 * Test endpoint to verify route is accessible
 */
export async function GET() {
  return new Response(
    JSON.stringify({
      message: "Execute endpoint is accessible (stateless mode)",
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}

/**
 * POST /api/metorial-session/execute
 * Execute a tool call using a stateless Metorial session (created fresh for each call)
 * Body: { serverDeploymentId: string, toolCall: { id, type, function: { name, arguments } } }
 * Returns: { result: any }
 */
export async function POST(request: NextRequest) {
  let statelessSession: any = null;

  try {
    const body = await request.json();
    const { serverDeploymentId, toolCall } = body;

    if (!serverDeploymentId || !toolCall) {
      return new Response(
        JSON.stringify({
          error: "serverDeploymentId and toolCall are required",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    console.log("[MetorialSession] Executing tool call (stateless):", {
      toolName: toolCall.function?.name,
      toolCallId: toolCall.id,
      serverDeploymentId,
    });

    // Create stateless Metorial session for this tool call
    const metorial = getMetorial();
    const metorialOpenAICompatible = createOpenAICompatibleMcpSdk({});
    const serverDeployments = serverDeploymentId
      .split(",")
      .map((id: string) => id.trim());

    // Create session and execute tool in one go
    const result = await new Promise<{ result: string }>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error("Tool execution timeout"));
      }, 30000);

      metorial
        .withProviderSession(
          metorialOpenAICompatible,
          {
            serverDeployments,
            streaming: false, // Stateless, no need for streaming
          },
          async (session) => {
            try {
              statelessSession = session;
              console.log(
                "[MetorialSession] Stateless session created for tool:",
                {
                  toolName: toolCall.function?.name,
                }
              );

              // Execute tool call
              const responses = await session.callTools([toolCall]);
              const response = responses[0];

              console.log(
                "[MetorialSession] Tool call executed successfully:",
                {
                  toolName: toolCall.function?.name,
                  responseType: typeof response,
                }
              );

              // Format result
              let result: string;
              if (typeof response === "string") {
                result = response;
              } else {
                result = response?.content || JSON.stringify(response);
              }

              clearTimeout(timeoutId);
              resolve({ result });
            } catch (error) {
              clearTimeout(timeoutId);
              reject(error);
            }
          }
        )
        .catch((error) => {
          clearTimeout(timeoutId);
          console.error("[MetorialSession] Stateless session error:", error);
          reject(error);
        });
    });

    return new Response(
      JSON.stringify({
        result: result.result,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("[MetorialSession] Tool execution error:", error);
    return new Response(
      JSON.stringify({
        error: "Failed to execute tool call",
        message: (error as Error).message,
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  } finally {
    // Stateless session will be cleaned up automatically by Metorial
    // No explicit cleanup needed
  }
}
