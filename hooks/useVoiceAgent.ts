import { useState, useCallback, useEffect } from "react";
import { useChat, type Message } from "@ai-sdk/react";
import { useAudioRecorder } from "./useAudioRecorder";
import { useAudioPlayer } from "./useAudioPlayer";

type VoiceAgentStatus =
  | "idle"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking";

interface UseVoiceAgentReturn {
  status: VoiceAgentStatus;
  messages: Message[];
  currentAssistantMessage: string | null;
  error: string | null;
  startRecording: () => Promise<void>;
  stopRecordingAndProcess: () => Promise<void>;
  stopConversation: () => void;
  isActive: boolean;
}

export function useVoiceAgent(): UseVoiceAgentReturn {
  const [status, setStatus] = useState<VoiceAgentStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [currentAssistantMessage, setCurrentAssistantMessage] = useState<
    string | null
  >(null);
  const {
    isRecording,
    startRecording,
    stopRecording,
    error: recorderError,
  } = useAudioRecorder();
  const { playAudio, stopAudio, error: playerError } = useAudioPlayer();

  // Get user's timezone
  const userTimezone = typeof Intl !== 'undefined' 
    ? Intl.DateTimeFormat().resolvedOptions().timeZone 
    : undefined;

  const {
    messages,
    append,
    isLoading,
    error: chatError,
  } = useChat({
    api: "/api/chat",
    streamProtocol: "data", // Explicitly set to 'data' for AI SDK v4 compatibility
    body: userTimezone ? { timezone: userTimezone } : undefined,
    onFinish: async (message) => {
      console.log("[useVoiceAgent] onFinish called:", {
        role: message.role,
        hasContent: !!message.content,
        contentType: Array.isArray(message.content)
          ? "array"
          : typeof message.content,
        contentLength: Array.isArray(message.content)
          ? message.content.length
          : typeof message.content === "string"
          ? message.content.length
          : 0,
        fullMessage: message,
      });

      // When AI response is complete, generate speech
      if (message.role === "assistant" && message.content) {
        let text = Array.isArray(message.content)
          ? message.content
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join(" ")
          : typeof message.content === "string"
          ? message.content
          : "";

        console.log("[useVoiceAgent] Extracted text:", {
          textLength: text.length,
          textPreview: text.substring(0, 100),
          trimmed: text.trim().length > 0,
        });

        // Extract URLs, save them to resources.txt, and remove from text
        // Do this asynchronously without blocking speech generation
        if (text.trim().length > 0) {
          // Start URL processing in the background (don't await)
          const originalText = text;
          console.log("[useVoiceAgent] Starting URL processing for text (async)...");
          fetch("/api/process-urls", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              text: originalText,
              context: originalText.substring(0, 200), // Use first 200 chars as context
            }),
          })
            .then(async (response) => {
              if (response.ok) {
                const { cleanedText } = await response.json();
                console.log("[useVoiceAgent] ✅ Successfully processed URLs - removed from speech text");
                // Update the displayed text if we removed URLs (non-blocking)
                if (cleanedText !== originalText) {
                  setCurrentAssistantMessage(cleanedText);
                  console.log("[useVoiceAgent] Updated displayed text (URLs removed)");
                } else {
                  console.log("[useVoiceAgent] No URLs found in text");
                }
              } else {
                const errorData = await response.json().catch(() => ({}));
                console.warn("[useVoiceAgent] ⚠️ Failed to process URLs:", errorData.error || response.statusText);
              }
            })
            .catch((error) => {
              console.error("[useVoiceAgent] ❌ Error processing URLs:", error);
            });

          // Remove URLs synchronously using a simple regex (without waiting for summarization)
          // This ensures speech generation isn't blocked
          const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+|[\w-]+\.[a-z]{2,}(?:\/[^\s]*)?)/gi;
          text = text.replace(urlRegex, '').replace(/\s+/g, ' ').trim();
          console.log("[useVoiceAgent] Removed URLs from speech text (synchronous)");
        }

        if (text.trim()) {
          try {
            // Set the message text before setting status to speaking
            // This ensures TypewriterText has the text available immediately
            console.log(
              "[useVoiceAgent] Setting currentAssistantMessage and status to speaking"
            );
            setCurrentAssistantMessage(text);
            setStatus("speaking");
            const speechResponse = await fetch("/api/speech", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ text }),
            });

            if (!speechResponse.ok) {
              const errorData = await speechResponse.json();
              throw new Error(errorData.error || "Speech generation failed");
            }

            const { audio } = await speechResponse.json();
            try {
              await playAudio(audio);
              setStatus("idle");
            } catch (playError) {
              // Audio playback failed - show user-friendly error
              const errorMessage =
                playError instanceof Error
                  ? playError.message
                  : "Failed to play audio. Please click anywhere on the page to enable audio playback.";
              setError(errorMessage);
              setStatus("idle");
              // Don't throw - allow the conversation to continue
            }
          } catch (err) {
            const errorMessage =
              err instanceof Error
                ? err.message
                : "Failed to generate or play speech";
            setError(errorMessage);
            setStatus("idle");
            setCurrentAssistantMessage(null);
          }
        } else {
          // No text content, return to idle
          setStatus("idle");
          setCurrentAssistantMessage(null);
        }
      } else if (message.role === "assistant" && !message.content) {
        // Message completed but no text content - likely just tool calls
        console.warn("[useVoiceAgent] ⚠️ Assistant message with no text content - AI made tool calls but returned no response");
        setStatus("idle");
        setCurrentAssistantMessage(null);
      } else {
        // User message or other case
        setStatus("idle");
        setCurrentAssistantMessage(null);
      }
    },
    onError: (error) => {
      console.error("Chat error:", error);
      
      // Check if this is a quota error
      const errorMessage = error.message || "";
      const isQuotaError = errorMessage.includes("quota") || 
        errorMessage.includes("insufficient_quota") ||
        (error as any)?.status === 429 ||
        (error as any)?.code === "insufficient_quota";
      
      if (isQuotaError) {
        setError(
          "OpenAI API quota has been exceeded. Please check your OpenAI account billing settings to add credits or upgrade your plan."
        );
      } else {
        setError(errorMessage || "Failed to generate response");
      }
      
      setStatus("idle");
      setCurrentAssistantMessage(null);
    },
  });

  const handleStartRecording = useCallback(async () => {
    try {
      setError(null);
      
      // Check if this is the first interaction (no messages yet)
      const isFirstInteraction = messages.length === 0;
      
      if (isFirstInteraction) {
        // On first click, AI should speak proactively
        // Set status to thinking immediately to show we're processing
        // This must happen synchronously to disable the button immediately
        setStatus("thinking");
        
        // Trigger a proactive greeting message that will prompt the checkup
        // This uses an empty user message to trigger the AI to start talking
        try {
          await append({
            role: "user",
            content: "", // Empty content will trigger proactive greeting in the system prompt
          });
          // Status will be updated by the chat flow (thinking -> speaking -> idle)
        } catch (appendError) {
          console.error("[useVoiceAgent] Failed to start check-in:", appendError);
          setError(
            appendError instanceof Error
              ? appendError.message
              : "Failed to start check-in. Please try again."
          );
          setStatus("idle");
        }
        
        // Don't start recording yet - wait for user to be ready
        // The AI will speak first, then user can respond
      } else {
        // Normal flow: start recording
        setStatus("recording");
        await startRecording();
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to start recording";
      setError(errorMessage);
      setStatus("idle");
    }
  }, [startRecording, messages, append]);

  const stopRecordingAndProcess = useCallback(async () => {
    try {
      setError(null);

      // Step 1: Stop recording and get audio blob
      const audioBlob = await stopRecording();
      if (!audioBlob) {
        setError("No audio recorded");
        setStatus("idle");
        return;
      }

      // Check if audio blob is empty or too small (likely no speech)
      if (audioBlob.size === 0) {
        setError("No audio recorded");
        setStatus("idle");
        return;
      }

      // Minimum size check - audio that's too small likely has no speech
      if (audioBlob.size < 1000) {
        setError("Audio recording too short - please try speaking again");
        setStatus("idle");
        return;
      }

      // Step 2: Transcribe audio
      setStatus("transcribing");
      const formData = new FormData();
      formData.append("audio", audioBlob, "recording.webm");

      const transcribeResponse = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });

      if (!transcribeResponse.ok) {
        const errorData = await transcribeResponse.json();
        // Provide user-friendly error messages
        const errorMessage = errorData.error || errorData.details || "Transcription failed";
        throw new Error(errorMessage);
      }

      const { text } = await transcribeResponse.json();
      if (!text || text.trim().length === 0) {
        setError("No speech detected - please try speaking again");
        setStatus("idle");
        return;
      }

      // Step 3: Generate AI response (streaming)
      setStatus("thinking");
      await append({
        role: "user",
        content: text,
      });
      // Speech generation will be handled by onFinish callback
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "An error occurred";
      setError(errorMessage);
      setStatus("idle");
    }
  }, [stopRecording, append]);

  const stopConversation = useCallback(() => {
    stopAudio();
    if (isRecording) {
      stopRecording();
    }
    setStatus("idle");
  }, [stopAudio, isRecording, stopRecording]);

  // Update status based on recording state
  useEffect(() => {
    if (isRecording && status !== "recording") {
      setStatus("recording");
    }
  }, [isRecording, status]);

  // Update status based on loading state
  useEffect(() => {
    if (isLoading && status === "transcribing") {
      setStatus("thinking");
    } else if (!isLoading && status === "thinking") {
      // Stream completed but onFinish might not have fired yet
      // Check if we have a recent assistant message
      const lastMessage = messages[messages.length - 1];
      const hasRecentResponse =
        lastMessage &&
        lastMessage.role === "assistant" &&
        lastMessage.content &&
        (Array.isArray(lastMessage.content)
          ? lastMessage.content.some(
              (part) => part.type === "text" && part.text?.trim()
            )
          : typeof lastMessage.content === "string" &&
            lastMessage.content.trim());

      if (hasRecentResponse) {
        // We have a response, onFinish should handle it
        // Give it a short grace period
        const timeout = setTimeout(() => {
          // If still in thinking state after 2 seconds, something went wrong
          if (status === "thinking") {
            console.warn(
              "Stream completed but onFinish did not fire, resetting to idle"
            );
            setStatus("idle");
          }
        }, 2000);
        return () => clearTimeout(timeout);
      } else {
        // No response received, reset immediately
        console.warn(
          "Stream completed but no response received, resetting to idle"
        );
        setStatus("idle");
      }
    }
  }, [isLoading, status, messages]);

  // Handle chat errors
  useEffect(() => {
    if (chatError) {
      setError(chatError.message || "Chat error occurred");
      setStatus("idle");
    }
  }, [chatError]);

  // Update error from sub-hooks
  const combinedError =
    error || recorderError?.message || playerError?.message || null;

  return {
    status,
    messages,
    currentAssistantMessage,
    error: combinedError,
    startRecording: handleStartRecording,
    stopRecordingAndProcess,
    stopConversation,
    isActive: status !== "idle",
  };
}
