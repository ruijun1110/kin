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
      });

      // When AI response is complete, generate speech
      if (message.role === "assistant" && message.content) {
        const text = Array.isArray(message.content)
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
      } else {
        // Message completed but no content, return to idle
        setStatus("idle");
        setCurrentAssistantMessage(null);
      }
    },
    onError: (error) => {
      console.error("Chat error:", error);
      setError(error.message || "Failed to generate response");
      setStatus("idle");
      setCurrentAssistantMessage(null);
    },
  });

  const handleStartRecording = useCallback(async () => {
    try {
      setError(null);
      setStatus("recording");
      await startRecording();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to start recording";
      setError(errorMessage);
      setStatus("idle");
    }
  }, [startRecording]);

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
        throw new Error(errorData.error || "Transcription failed");
      }

      const { text } = await transcribeResponse.json();
      if (!text || text.trim().length === 0) {
        setError("No speech detected");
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
