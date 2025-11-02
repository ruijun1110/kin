import { useEffect } from "react";
import { useVoiceAgent } from "./useVoiceAgent";
import { useRealtimeVoiceAgent } from "./useRealtimeVoiceAgent";

/**
 * Factory hook that selects between AI SDK implementation (fallback)
 * and Realtime API implementation based on feature flag.
 *
 * Defaults to existing AI SDK implementation for safety.
 */
export function useVoiceAgentFactory() {
  const useRealtime = process.env.NEXT_PUBLIC_USE_REALTIME_API === "true";

  // Log which implementation is being used
  useEffect(() => {
    console.log("[useVoiceAgentFactory] Using:", useRealtime ? "Realtime API" : "AI SDK");
    console.log("[useVoiceAgentFactory] NEXT_PUBLIC_USE_REALTIME_API:", process.env.NEXT_PUBLIC_USE_REALTIME_API);
  }, [useRealtime]);

  try {
    return useRealtime ? useRealtimeVoiceAgent() : useVoiceAgent();
  } catch (error) {
    // Automatic fallback on error
    console.error(
      "[useVoiceAgentFactory] Realtime implementation failed, falling back:",
      error
    );
    return useVoiceAgent();
  }
}
