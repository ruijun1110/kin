/**
 * OpenAI Realtime API Tools Configuration
 *
 * This file contains all the tool definitions for the OpenAI Realtime API.
 * Add new tools here following the JSON Schema format.
 *
 * HOW TO ADD TOOLS:
 * =================
 *
 * 1. Add a new tool object to the array returned by getRealtimeTools()
 *    Each tool must follow this structure:
 *
 *    {
 *      type: "function",                    // Always "function" for Realtime API
 *      name: "your_tool_name",              // Unique identifier for your tool
 *      description: "Clear description",    // How the model decides to use this tool
 *      parameters: {
 *        type: "object",                    // Always "object" for the root
 *        properties: {                      // Define your parameters here
 *          paramName: {
 *            type: "string" | "number" | "boolean" | "array" | "object",
 *            description: "What this parameter does",
 *            enum?: ["option1", "option2"], // Optional: restrict to specific values
 *          },
 *        },
 *        required: ["paramName"],           // List of required parameters
 *      },
 *    }
 *
 * 2. Add a handler function in lib/tool-handlers.ts
 *    - Add a case in the switch statement for your tool name
 *    - Create a handler function that processes the tool call
 *
 * 3. The tool will automatically be available to the Realtime API session
 *
 * EXAMPLE TOOL:
 * =============
 *
 * {
 *   type: "function",
 *   name: "send_email",
 *   description: "Send an email to a recipient with a subject and body.",
 *   parameters: {
 *     type: "object",
 *     properties: {
 *       to: {
 *         type: "string",
 *         description: "Email address of the recipient",
 *       },
 *       subject: {
 *         type: "string",
 *         description: "Subject line of the email",
 *       },
 *       body: {
 *         type: "string",
 *         description: "Body content of the email",
 *       },
 *       priority: {
 *         type: "string",
 *         enum: ["low", "normal", "high"],
 *         description: "Email priority level",
 *       },
 *     },
 *     required: ["to", "subject", "body"],
 *   },
 * },
 *
 * TOOL CHOICE OPTIONS:
 * ===================
 *
 * Modify getToolChoice() to control when tools are used:
 * - "auto": Model decides when to use tools (recommended)
 * - "none": Disable all tool usage
 * - { type: "function", function: { name: "tool_name" } }: Force specific tool
 *
 * Documentation: https://platform.openai.com/docs/api-reference/realtime
 */

export interface RealtimeTool {
  type: "function";
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
  };
}

/**
 * Get all available tools for the Realtime API session
 */
export function getRealtimeTools(): RealtimeTool[] {
  return [
    {
      type: "function",
      name: "getting_weather",
      description: "Get the weather for a given location.",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description: "The location for the weather.",
          },
        },
        required: ["location"],
      },
    },
    // Add more tools here as needed
    // Example:
    // {
    //   type: "function",
    //   name: "your_tool_name",
    //   description: "Description of what your tool does.",
    //   parameters: {
    //     type: "object",
    //     properties: {
    //       param1: {
    //         type: "string",
    //         description: "Description of param1",
    //       },
    //       param2: {
    //         type: "number",
    //         description: "Description of param2",
    //       },
    //     },
    //     required: ["param1"],
    //   },
    // },
  ];
}

/**
 * Tool choice configuration
 * Options:
 * - "auto": Let the model decide when to use tools
 * - "none": Don't use any tools
 * - { type: "function", function: { name: "tool_name" } }: Force a specific tool
 */
export type ToolChoice =
  | "auto"
  | "none"
  | { type: "function"; function: { name: string } };

/**
 * Get the tool choice setting
 * Defaults to "auto" to let the model decide
 */
export function getToolChoice(): ToolChoice {
  return "auto";
}
