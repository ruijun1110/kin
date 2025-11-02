/**
 * Modular tool handlers for WebRTC voice agent.
 * Each tool should have its own handler function for easy editing and maintenance.
 */

export interface ToolCallEvent {
  toolCall?: {
    id?: string;
    name?: string;
    function?: {
      name?: string;
      arguments?: string;
    };
  };
  item?: {
    type?: string;
    name?: string;
    tool_call_id?: string;
    tool_call?: {
      id?: string;
      name?: string;
      function?: {
        name?: string;
        arguments?: string;
      };
    };
  };
  required?: {
    type?: string;
    name?: string;
    arguments?: string;
  };
  [key: string]: any; // Allow additional properties for flexibility
}

/**
 * Extract tool name from various event formats
 */
function getToolName(event: ToolCallEvent): string | null {
  // Try item.tool_call.name first
  if (event.item?.tool_call?.name) {
    return event.item.tool_call.name;
  }
  // Try item.tool_call.function.name
  if (event.item?.tool_call?.function?.name) {
    return event.item.tool_call.function.name;
  }
  // Try toolCall.name
  if (event.toolCall?.name) {
    return event.toolCall.name;
  }
  // Try toolCall.function.name
  if (event.toolCall?.function?.name) {
    return event.toolCall.function.name;
  }
  // Try item.name (direct name on item)
  if (event.item?.name) {
    return event.item.name;
  }
  // Try required.name (for response.required events)
  if (event.required?.name) {
    return event.required.name;
  }

  return null;
}

/**
 * Handle tool call execution.
 * This is a modular switch statement that routes to specific tool handlers.
 */
export function handleToolCall(event: ToolCallEvent): void {
  const toolName = getToolName(event);

  if (!toolName) {
    console.error("❌ [ToolHandler] No tool name found in event structure:", {
      hasItem: !!event.item,
      hasToolCall: !!event.toolCall,
      hasRequired: !!event.required,
      itemType: event.item?.type,
    });
    return;
  }

  // Extract tool arguments
  const toolArgs = extractToolArguments(event);

  console.log("🔧 [ToolHandler] Executing tool call:", {
    toolName,
    toolArgs,
    source: "Metorial/RealtimeAgent",
  });

  // Modular switch statement for tool routing
  switch (toolName) {
    case "getting_weather":
      handleGettingWeather(event, toolArgs);
      break;

    // Add more tool cases here as needed
    // Example:
    // case "another_tool":
    //   handleAnotherTool(event, toolArgs);
    //   break;

    default:
      console.warn(
        `⚠️ [ToolHandler] Unknown tool: "${toolName}". Tool executed by Metorial but no handler defined.`
      );
      break;
  }
}

/**
 * Extract tool arguments from various event formats
 */
function extractToolArguments(event: ToolCallEvent): any | null {
  try {
    // Try item.tool_call.function.arguments
    if (event.item?.tool_call?.function?.arguments) {
      const args =
        typeof event.item.tool_call.function.arguments === "string"
          ? JSON.parse(event.item.tool_call.function.arguments)
          : event.item.tool_call.function.arguments;
      return args;
    }
    // Try toolCall.function.arguments
    if (event.toolCall?.function?.arguments) {
      const args =
        typeof event.toolCall.function.arguments === "string"
          ? JSON.parse(event.toolCall.function.arguments)
          : event.toolCall.function.arguments;
      return args;
    }
    // Try required.arguments (for response.required events)
    if (event.required?.arguments) {
      const args =
        typeof event.required.arguments === "string"
          ? JSON.parse(event.required.arguments)
          : event.required.arguments;
      return args;
    }
  } catch (err) {
    console.error("[ToolHandler] Error parsing tool arguments:", err);
  }
  return null;
}

/**
 * Handler for getting_weather tool
 */
function handleGettingWeather(event: ToolCallEvent, args: any): void {
  if (args?.location) {
    console.log(
      `🌤️ [ToolHandler] Executing getting_weather for: ${args.location}`
    );
    // TODO: Implement actual weather fetching logic
    // For now, just log the tool name and arguments
  } else {
    console.warn(
      "⚠️ [ToolHandler] getting_weather called without location argument"
    );
  }
}
