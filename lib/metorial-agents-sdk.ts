import { tool } from "@openai/agents/realtime";
import { z } from "zod";

/**
 * Converts Metorial tool format to RealtimeAgent tool format.
 * Metorial provides tools in OpenAI-compatible format, which we need to convert
 * to the format expected by @openai/agents/realtime tool() function.
 */
export function convertMetorialToolToRealtimeAgentTool(
  toolName: string,
  metorialTool: any,
  metorialSession: any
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
      // Create OpenAI-style tool call for Metorial
      const toolCall = {
        id: `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        type: "function" as const,
        function: {
          name: toolName,
          arguments: JSON.stringify(args),
        },
      };

      // Execute via Metorial session
      const responses = await metorialSession.callTools([toolCall]);
      const response = responses[0];

      // Return result in format expected by Realtime API
      if (typeof response === "string") {
        return response;
      }
      return response?.content || JSON.stringify(response);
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
