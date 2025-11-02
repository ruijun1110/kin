import { tool } from "@openai/agents/realtime";
import { z } from "zod";

/**
 * Converts Metorial tool format to RealtimeAgent tool format.
 * Metorial provides tools in OpenAI-compatible format, which we need to convert
 * to the format expected by @openai/agents/realtime tool() function.
 *
 * Tool execution is proxied to server-side via stateless session (serverDeploymentId).
 */
export function convertMetorialToolToRealtimeAgentTool(
  toolName: string,
  metorialTool: any,
  serverDeploymentId: string
) {
  const toolDef = metorialTool.function || metorialTool;

  // Extract JSON Schema from Metorial tool
  const jsonSchema = toolDef.parameters || toolDef.input?.schema || {};

  // Convert JSON Schema to Zod schema
  // This is a simplified conversion - for complex schemas, you may need a utility library
  const zodSchema = convertJsonSchemaToZod(jsonSchema);

  return tool({
    name: toolDef.name || toolName,
    description: toolDef.description || "",
    parameters: zodSchema,
    execute: async (args: any, details?: any) => {
      console.log(`🔨 [MetorialTool] Executing tool: "${toolName}"`, {
        args,
        details,
        serverDeploymentId,
        source: "RealtimeAgent/WebRTC",
      });

      // Create OpenAI-style tool call for Metorial
      const toolCall = {
        id: `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        type: "function" as const,
        function: {
          name: toolName,
          arguments: JSON.stringify(args),
        },
      };

      try {
        // Execute via stateless server-side Metorial session
        console.log(
          `🔨 [MetorialTool] Calling execute endpoint for tool "${toolName}"`,
          {
            serverDeploymentId,
            toolCallId: toolCall.id,
            endpoint: "/api/metorial-session/execute",
          }
        );

        const response = await fetch("/api/metorial-session/execute", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            serverDeploymentId,
            toolCall,
          }),
        });

        console.log(`📡 [MetorialTool] Execute response status:`, {
          status: response.status,
          statusText: response.statusText,
          toolName,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            errorData.message || `Tool execution failed: ${response.status}`
          );
        }

        const data = await response.json();
        const result = data.result || data.response;

        console.log(
          `✅ [MetorialTool] Tool "${toolName}" executed successfully`,
          {
            responseType: typeof result,
            responsePreview:
              typeof result === "string"
                ? result.substring(0, 100)
                : JSON.stringify(result).substring(0, 100),
          }
        );

        // Return result in format expected by Realtime API
        if (typeof result === "string") {
          return result;
        }
        return result?.content || JSON.stringify(result);
      } catch (error) {
        console.error(
          `❌ [MetorialTool] Error executing tool "${toolName}":`,
          error
        );
        throw error;
      }
    },
  });
}

/**
 * Simple JSON Schema to Zod conversion.
 * For production, consider using a library like zod-to-json-schema in reverse,
 * or a more comprehensive converter.
 */
function convertJsonSchemaToZod(jsonSchema: any): z.ZodObject<any> {
  if (!jsonSchema || jsonSchema.type !== "object") {
    return z.object({});
  }

  const shape: Record<string, z.ZodTypeAny> = {};

  if (jsonSchema.properties) {
    for (const [key, prop] of Object.entries(jsonSchema.properties)) {
      const propSchema = prop as any;
      let zodType: z.ZodTypeAny;

      switch (propSchema.type) {
        case "string":
          zodType = z.string();
          break;
        case "number":
          zodType = z.number();
          break;
        case "integer":
          zodType = z.number().int();
          break;
        case "boolean":
          zodType = z.boolean();
          break;
        case "array":
          zodType = z.array(z.any());
          break;
        default:
          zodType = z.any();
      }

      // Add description if present
      if (propSchema.description) {
        zodType = zodType.describe(propSchema.description);
      }

      // Mark as optional if not in required array
      const required = jsonSchema.required || [];
      if (!required.includes(key)) {
        zodType = zodType.optional();
      }

      shape[key] = zodType;
    }
  }

  return z.object(shape);
}
