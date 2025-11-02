import { NextRequest } from "next/server";
import { getMetorial } from "@/lib/metorial";
import { createOpenAICompatibleMcpSdk } from "@metorial/openai-compatible";

/**
 * POST /api/metorial-session
 * Initialize a Metorial session and return tool definitions
 * Body: { serverDeploymentId: string }
 * Returns: { sessionId: string, tools: ToolDefinition[] }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { serverDeploymentId } = body;

    if (!serverDeploymentId) {
      return new Response(
        JSON.stringify({ error: "serverDeploymentId is required" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Check if Metorial API key is configured
    const metorialApiKey =
      process.env.METORIAL_API_KEY || process.env.NEXT_PUBLIC_METORIAL_API_KEY;
    if (!metorialApiKey) {
      console.error("[MetorialSession] METORIAL_API_KEY is not configured");
      return new Response(
        JSON.stringify({ error: "METORIAL_API_KEY not configured" }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    console.log("[MetorialSession] Fetching tool definitions (stateless):", {
      serverDeploymentId,
    });

    // Create Metorial instance (server-side only)
    const metorial = getMetorial();
    const metorialOpenAICompatible = createOpenAICompatibleMcpSdk({});
    const serverDeployments = serverDeploymentId
      .split(",")
      .map((id: string) => id.trim());

    // Create a temporary session to fetch tool definitions (stateless)
    const result = await new Promise<{
      sessionId: string; // Still return sessionId for backward compatibility, but not used
      tools: Array<{
        name: string;
        description: string;
        parameters: any;
      }>;
    }>((resolve, reject) => {
      let tempSession: any = null;

      // Set timeout for session initialization
      const timeoutId = setTimeout(() => {
        reject(new Error("Session initialization timeout"));
      }, 30000);

      metorial
        .withProviderSession(
          metorialOpenAICompatible,
          {
            serverDeployments,
            streaming: false, // Stateless, just need tool definitions
          },
          async (metorialSession) => {
            try {
              tempSession = metorialSession;

              // Extract tool definitions
              const metorialTools = metorialSession.tools || {};
              const tools: Array<{
                name: string;
                description: string;
                parameters: any;
              }> = [];

              for (const [toolName, tool] of Object.entries(metorialTools)) {
                const toolDef = (tool as any).function || tool;
                tools.push({
                  name: toolDef.name || toolName,
                  description: toolDef.description || "",
                  parameters: toolDef.parameters || toolDef.input?.schema || {},
                });
              }

              console.log("[MetorialSession] Tool definitions fetched:", {
                toolCount: tools.length,
                toolNames: tools.map((t) => t.name),
              });

              // Session is stateless, will be cleaned up automatically
              clearTimeout(timeoutId);
              resolve({
                sessionId: "stateless", // Not used, but kept for compatibility
                tools,
              });
            } catch (error) {
              clearTimeout(timeoutId);
              reject(error);
            }
          }
        )
        .catch((error) => {
          clearTimeout(timeoutId);
          console.error(
            "[MetorialSession] Session initialization error:",
            error
          );
          reject(error);
        });
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[MetorialSession] Error:", (error as Error).message);
    return new Response(
      JSON.stringify({
        error: "Failed to initialize Metorial session",
        message: (error as Error).message,
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}

/**
 * DELETE /api/metorial-session
 * No-op endpoint for backward compatibility (sessions are now stateless)
 */
export async function DELETE(request: NextRequest) {
  return new Response(
    JSON.stringify({
      success: true,
      message: "Stateless mode - no session cleanup needed",
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}
