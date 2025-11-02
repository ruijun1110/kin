import { useState, useCallback, useEffect, useRef } from "react";
import type { Message } from "@ai-sdk/react";
import {
  RealtimeAgent,
  RealtimeSession,
  OpenAIRealtimeWebSocket,
} from "@openai/agents/realtime";
import { createOpenAICompatibleMcpSdk } from "@metorial/openai-compatible";
import { getMetorial } from "@/lib/metorial";
import { convertMetorialToolToRealtimeAgentTool } from "@/lib/metorial-agents-sdk";
import type { VoiceAgentStatus } from "@/types/voice-dagent";
import type { UseVoiceAgentReturn } from "./useVoiceAgent";

const REALTIME_SAMPLE_RATE = 24000;

export function useRealtimeVoiceAgent(): UseVoiceAgentReturn {
  const [status, setStatus] = useState<VoiceAgentStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [currentAssistantMessage, setCurrentAssistantMessage] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<Message[]>([]);

  // Realtime session refs - simplified state management
  const agentRef = useRef<RealtimeAgent | null>(null);
  const sessionRef = useRef<RealtimeSession | null>(null);
  const metorialSessionRef = useRef<any>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const playbackTimeRef = useRef<number>(0);
  // Track audio sources with their associated response IDs for filtering
  const activeSourcesRef = useRef<
    Array<{ source: AudioBufferSourceNode; responseId: string | null }>
  >([]);
  const shouldStreamAudioRef = useRef<boolean>(true);
  const resumeMicAfterPlaybackRef = useRef<boolean>(true);
  // Track current response ID with timestamp for validation
  const currentResponseIdRef = useRef<{ id: string; createdAt: number } | null>(
    null
  );

  // Initialize RealtimeAgent with Metorial tools
  useEffect(() => {
    let isMounted = true;

    async function initializeAgent() {
      try {
        // Check if Metorial is configured
        // Note: These should be server-side only, accessed via API endpoint
        // For now using NEXT_PUBLIC as placeholder - should use relay endpoint
        const serverDeploymentId =
          process.env.NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID;

        const metorialApiKeyAvailable =
          typeof process !== "undefined" &&
          typeof process.env !== "undefined" &&
          typeof process.env.METORIAL_API_KEY === "string" &&
          process.env.METORIAL_API_KEY.length > 0;

        const hasMetorialConfig = Boolean(
          serverDeploymentId && metorialApiKeyAvailable
        );

        let agentTools: any[] = [];
        const createSession = (agent: RealtimeAgent) =>
          new RealtimeSession(agent, {
            model: "gpt-realtime-mini",
            config: {
              turnDetection: {
                type: "server_vad",
                eagerness: "medium",
                createResponse: true,
                interruptResponse: true,
                threshold: 0.75,
                silenceDurationMs: 900,
                prefixPaddingMs: 250,
                idleTimeoutMs: 2000,
              },
              //   inputAudioTranscription: {
              //     model: "whisper-1",
              //   },
            },
            transport: new OpenAIRealtimeWebSocket(),
          });

        // Initialize Metorial if configured
        if (hasMetorialConfig) {
          try {
            const metorial = getMetorial();
            const metorialOpenAICompatible = createOpenAICompatibleMcpSdk({});
            const serverDeployments = serverDeploymentId!
              .split(",")
              .map((id) => id.trim());

            await metorial.withProviderSession(
              metorialOpenAICompatible,
              {
                serverDeployments,
                streaming: true,
              },
              async (metorialSession) => {
                if (!isMounted) return;

                metorialSessionRef.current = metorialSession;

                // Convert Metorial tools to RealtimeAgent tools
                for (const [toolName, tool] of Object.entries(
                  metorialSession.tools || {}
                )) {
                  try {
                    const realtimeTool = convertMetorialToolToRealtimeAgentTool(
                      toolName,
                      tool,
                      metorialSession
                    );
                    agentTools.push(realtimeTool);
                  } catch (toolError) {
                    console.error(
                      `Error converting tool ${toolName}:`,
                      toolError
                    );
                  }
                }

                // Create RealtimeAgent with tools
                const agent = new RealtimeAgent({
                  name: "Voice Assistant",
                  instructions:
                    "You are a helpful, friendly, and conversational AI assistant.",
                  tools: agentTools,
                });

                // Create RealtimeSession with WebSocket transport
                const session = createSession(agent);

                if (isMounted) {
                  agentRef.current = agent;
                  sessionRef.current = session;

                  // Set up event handlers
                  setupSessionHandlers(session);

                  // Auto-connect session and set up continuous audio streaming
                  connectSessionAndSetupAudio(session);
                }
              }
            );
          } catch (metorialError) {
            console.error("Metorial initialization error:", metorialError);
            console.warn(
              "[Realtime] Falling back to realtime agent without Metorial tools. For browser support, expose Metorial capabilities through a server endpoint."
            );
            // Fallback: create agent without tools
            if (isMounted) {
              const agent = new RealtimeAgent({
                name: "Voice Assistant",
                instructions:
                  "You are a helpful, friendly, and conversational AI assistant.",
              });

              const session = createSession(agent);

              agentRef.current = agent;
              sessionRef.current = session;
              setupSessionHandlers(session);

              // Auto-connect session and set up continuous audio streaming
              connectSessionAndSetupAudio(session);
            }
          }
        } else {
          // No Metorial, create agent without tools
          const agent = new RealtimeAgent({
            name: "Voice Assistant",
            instructions:
              "You are a helpful, friendly, and conversational AI assistant.",
          });

          const session = createSession(agent);

          if (isMounted) {
            agentRef.current = agent;
            sessionRef.current = session;
            setupSessionHandlers(session);

            // Auto-connect session and set up continuous audio streaming
            connectSessionAndSetupAudio(session);
          }
        }
      } catch (err) {
        console.error("Failed to initialize RealtimeAgent:", err);
        if (isMounted) {
          setError(
            err instanceof Error ? err.message : "Failed to initialize agent"
          );
        }
      }
    }

    initializeAgent();

    return () => {
      isMounted = false;
      cleanup();
    };
  }, []);

  // Helper to validate if event belongs to current response
  const isCurrentResponse = (
    responseId: string | null | undefined
  ): boolean => {
    if (!responseId || !currentResponseIdRef.current) {
      return false;
    }
    return currentResponseIdRef.current.id === responseId;
  };

  // Set up session event handlers
  const setupSessionHandlers = (session: RealtimeSession) => {
    // Handle audio output from agent
    // Note: Audio events may not include response_id directly, but we track by response lifecycle
    // Audio chunks arrive after response.created, so they belong to the current response
    session.on("audio", async (event: any) => {
      try {
        const audioEvent = event as {
          data?: ArrayBuffer;
          response_id?: string;
        };
        const audioData = audioEvent?.data;
        const responseId = audioEvent?.response_id;

        // Only play audio if we have a current response tracked
        // Audio chunks arrive after response.created, so they belong to current response
        if (!currentResponseIdRef.current) {
          console.log("[Realtime] Ignoring audio chunk - no current response", {
            audioResponseId: responseId,
          });
          return;
        }

        // If response_id is provided, validate it matches current response
        if (responseId && !isCurrentResponse(responseId)) {
          console.log(
            "[Realtime] Ignoring audio chunk - not from current response",
            {
              currentResponseId: currentResponseIdRef.current?.id,
              audioResponseId: responseId,
            }
          );
          return;
        }

        if (audioData && audioData.byteLength > 0) {
          const currentResponseId = currentResponseIdRef.current?.id || null;
          console.log("[Realtime] Playing audio chunk", {
            responseId: currentResponseId,
            size: audioData.byteLength,
          });
          playRealtimeAudio(audioData, currentResponseId);
        }
      } catch (audioError) {
        console.error("[Realtime] Error playing audio:", audioError);
      }
    });

    session.on("audio_start", () => {
      console.log("[Realtime] audio_start event", {
        currentResponseId: currentResponseIdRef.current?.id,
      });
      // Stop any previous audio when new audio starts
      stopRealtimeAudio({ allowMic: false });
      shouldStreamAudioRef.current = false;
      setStatus("speaking");
    });

    session.on("audio_stopped", () => {
      console.log("[Realtime] audio_stopped event", {
        currentResponseId: currentResponseIdRef.current?.id,
      });
      // Audio stopped but response might still be wrapping up
      setStatus((prev) => (prev === "speaking" ? "thinking" : prev));
    });

    session.on("transport_event", (event: any) => {
      if (!event || typeof event !== "object") {
        return;
      }

      console.log("[Realtime] transport_event", {
        type: event.type,
        responseId: event.response_id || event.response?.id,
        currentResponseId: currentResponseIdRef.current?.id,
      });

      switch (event.type) {
        case "input_audio_buffer.speech_started":
          shouldStreamAudioRef.current = true;
          setStatus((prev) =>
            prev === "speaking" || prev === "thinking" ? prev : "recording"
          );
          break;
        case "input_audio_buffer.speech_stopped":
          setStatus((prev) => (prev === "recording" ? "thinking" : prev));
          break;
        case "response.created": {
          const responseId =
            typeof event.response?.id === "string" ? event.response.id : null;
          const previousResponseId = currentResponseIdRef.current?.id;
          console.log("[Realtime] response.created", {
            responseId,
            previousResponseId,
            timestamp: Date.now(),
            activeSourcesBeforeCleanup: activeSourcesRef.current.length,
          });

          // Complete cleanup: stop ALL audio from previous response BEFORE setting new one
          // This ensures old scheduled audio is cancelled per WebSocket requirements
          stopRealtimeAudio({ allowMic: false });

          // Clear transcript state
          setCurrentAssistantMessage("");

          // Set new response ID atomically after cleanup
          currentResponseIdRef.current = responseId
            ? { id: responseId, createdAt: Date.now() }
            : null;
          setStatus("thinking");
          break;
        }
        case "response.output_audio_transcript.delta":
        case "response.output_text.delta": {
          // Validate this delta belongs to current response
          const responseId = event.response_id || event.response?.id;
          if (!isCurrentResponse(responseId)) {
            console.log(
              "[Realtime] Ignoring delta - not from current response",
              {
                currentResponseId: currentResponseIdRef.current?.id,
                deltaResponseId: responseId,
              }
            );
            break;
          }

          const delta = typeof event.delta === "string" ? event.delta : "";
          if (!delta) break;

          // Use SDK-provided transcript directly, update state
          setCurrentAssistantMessage((prev) => (prev || "") + delta);
          console.log("[Realtime] Delta update", {
            responseId: currentResponseIdRef.current?.id,
            deltaLength: delta.length,
          });
          break;
        }
        case "response.output_audio_transcript.done":
        case "response.output_text.done": {
          // Validate this done event belongs to current response
          const responseId = event.response_id || event.response?.id;
          if (!isCurrentResponse(responseId)) {
            console.log(
              "[Realtime] Ignoring done - not from current response",
              {
                currentResponseId: currentResponseIdRef.current?.id,
                doneResponseId: responseId,
              }
            );
            break;
          }

          // Use SDK-provided transcript/text directly
          const transcript =
            typeof event.transcript === "string"
              ? event.transcript
              : typeof event.text === "string"
              ? event.text
              : "";
          if (transcript) {
            setCurrentAssistantMessage(transcript);
            console.log("[Realtime] Transcript done", {
              responseId: currentResponseIdRef.current?.id,
              transcriptLength: transcript.length,
            });
          }
          break;
        }
        case "response.done":
        case "response.completed": {
          // Validate this is the current response before processing
          const responseId = event.response?.id;
          if (!isCurrentResponse(responseId)) {
            console.log(
              "[Realtime] Ignoring response.done - not current response",
              {
                currentResponseId: currentResponseIdRef.current?.id,
                doneResponseId: responseId,
              }
            );
            break;
          }

          const doneResponseId = currentResponseIdRef.current?.id;
          console.log("[Realtime] response.done", {
            responseId: doneResponseId,
            activeSources: activeSourcesRef.current.length,
          });

          // Clear transcript when response completes
          setCurrentAssistantMessage("");

          // Clear response ID - response is complete
          // Note: Audio sources will be cleaned up when they finish playing
          // or when a new response starts
          currentResponseIdRef.current = null;

          // If no audio playing, go to idle immediately
          // Otherwise, audio completion will handle status via onended callback
          if (activeSourcesRef.current.length === 0) {
            setStatus("idle");
            shouldStreamAudioRef.current = true;
          }
          break;
        }
        case "response.error": {
          // Only handle errors for current response
          const responseId = event.response?.id;
          if (!isCurrentResponse(responseId) && responseId) {
            console.log(
              "[Realtime] Ignoring response.error - not current response",
              {
                currentResponseId: currentResponseIdRef.current?.id,
                errorResponseId: responseId,
              }
            );
            break;
          }

          console.error("[Realtime] response.error", {
            responseId,
            error: event.error,
          });

          setCurrentAssistantMessage("");
          shouldStreamAudioRef.current = true;
          setStatus("idle");
          break;
        }
        default:
          break;
      }
    });

    // Handle conversation history updates
    // Skip updates during active response to avoid conflicts with streaming
    session.on("history_updated", (history: any[]) => {
      // Don't interfere with active response streaming
      if (currentResponseIdRef.current !== null) {
        console.log(
          "[Realtime] Skipping history_updated - active response streaming",
          {
            currentResponseId: currentResponseIdRef.current.id,
          }
        );
        return;
      }

      if (!history || history.length === 0) {
        setMessages([]);
        return;
      }

      // Convert Realtime history to Message format for completed messages only
      const convertedMessages: Message[] = history
        .filter((item: any) => item.type === "message")
        .map((item: any) => {
          const role =
            item.role === "user"
              ? "user"
              : item.role === "assistant"
              ? "assistant"
              : "system";

          // Use SDK-provided content directly (text or transcript)
          let content = "";
          if (typeof item.content === "string") {
            content = item.content;
          } else if (Array.isArray(item.content)) {
            // Extract text from content array using SDK standard format
            content = item.content
              .map((part: any) => {
                if (!part) return "";
                if (part.type === "text" || part.type === "output_text") {
                  return part.text ?? "";
                }
                if (
                  part.type === "output_audio_transcript" ||
                  part.type === "transcript"
                ) {
                  return part.transcript ?? "";
                }
                return "";
              })
              .filter((text: string) => text.length > 0)
              .join(" ");
          }

          return {
            id: item.id || item.item_id || `msg_${Date.now()}`,
            role,
            content,
          } as Message;
        });

      setMessages(convertedMessages);
      // Note: We don't update currentAssistantMessage from history during active streaming
      // It's managed by delta events only
    });

    // Handle interruptions
    // Per docs: "This can be used to immediately stop all audio playback"
    // Must clear ALL queued audio for WebSocket transport
    session.on("audio_interrupted", () => {
      console.log("[Realtime] audio_interrupted", {
        currentResponseId: currentResponseIdRef.current?.id,
        activeSources: activeSourcesRef.current.length,
      });

      // Stop ALL audio sources (playing and queued)
      stopRealtimeAudio({ allowMic: true });

      // Clear response tracking completely
      currentResponseIdRef.current = null;

      // Reset state
      setStatus("idle");
      setCurrentAssistantMessage("");
      shouldStreamAudioRef.current = true;
    });

    // Handle errors
    session.on("error", (err: any) => {
      console.error("Realtime session error:", err);
      setError(err.message || "Session error occurred");
      setStatus("idle");
    });
  };

  // Play audio from Realtime API (PCM16 format)
  // responseId: The ID of the response this audio belongs to (for filtering)
  const playRealtimeAudio = (
    audioData: ArrayBuffer,
    responseId: string | null = null
  ) => {
    // Defensive check: verify we have a current response before scheduling
    if (!currentResponseIdRef.current) {
      console.log("[Realtime] Ignoring audio - no current response tracked");
      return;
    }

    // Additional validation: if responseId provided, ensure it matches current
    if (responseId && currentResponseIdRef.current?.id !== responseId) {
      console.log("[Realtime] Ignoring audio - responseId mismatch", {
        provided: responseId,
        current: currentResponseIdRef.current?.id,
      });
      return;
    }
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext ||
          (window as any).webkitAudioContext)({
          sampleRate: REALTIME_SAMPLE_RATE,
        });
      }

      const audioContext = audioContextRef.current;

      const resumeContext = async () => {
        if (audioContext.state === "suspended") {
          try {
            await audioContext.resume();
          } catch (resumeError) {
            console.warn("Unable to resume AudioContext:", resumeError);
          }
        }
      };

      void resumeContext();

      const int16Data = new Int16Array(audioData);
      if (int16Data.length === 0) {
        return;
      }

      const float32Data = new Float32Array(int16Data.length);
      for (let i = 0; i < int16Data.length; i += 1) {
        float32Data[i] = int16Data[i] / 0x7fff;
      }

      const audioBuffer = audioContext.createBuffer(
        1,
        float32Data.length,
        REALTIME_SAMPLE_RATE
      );
      audioBuffer.copyToChannel(float32Data, 0, 0);

      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);

      resumeMicAfterPlaybackRef.current = true;

      const startAt = Math.max(
        audioContext.currentTime + 0.01,
        playbackTimeRef.current
      );
      source.start(startAt);
      playbackTimeRef.current = startAt + audioBuffer.duration;

      // Store source with its response ID for later filtering/cancellation
      const currentResponseId = currentResponseIdRef.current?.id || null;
      activeSourcesRef.current.push({ source, responseId: currentResponseId });
      setStatus("speaking");

      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter(
          (entry) => entry.source !== source
        );
        if (activeSourcesRef.current.length === 0) {
          playbackTimeRef.current = Math.max(
            audioContext.currentTime,
            playbackTimeRef.current
          );
          // When audio completes, if response is done, clear response ID and go to idle
          if (!currentResponseIdRef.current) {
            setStatus("idle");
          }
          if (resumeMicAfterPlaybackRef.current) {
            shouldStreamAudioRef.current = true;
          }
        }
      };
    } catch (err) {
      console.error("Error playing realtime audio:", err);
    }
  };

  // Stop audio playback
  // responseId: Optional filter - only stop sources matching this response ID
  //             If not provided, stops ALL audio sources
  const stopRealtimeAudio = ({
    allowMic = true,
    responseId,
  }: { allowMic?: boolean; responseId?: string | null } = {}) => {
    activeSourcesRef.current.forEach((entry) => {
      // If responseId filter provided, only stop matching sources
      if (responseId !== undefined && entry.responseId !== responseId) {
        return;
      }

      try {
        entry.source.stop();
        // Disconnect source to ensure it's fully cleaned up
        entry.source.disconnect();
      } catch (err) {
        // Ignore errors if the source has already stopped or disconnected
      }
    });

    // Remove stopped sources from tracking
    if (responseId !== undefined) {
      // Filter mode: only remove matching sources
      activeSourcesRef.current = activeSourcesRef.current.filter(
        (entry) => entry.responseId !== responseId
      );
    } else {
      // Clear all mode: remove everything
      activeSourcesRef.current = [];
    }
    if (audioContextRef.current) {
      playbackTimeRef.current = audioContextRef.current.currentTime;
    } else {
      playbackTimeRef.current = 0;
    }
    resumeMicAfterPlaybackRef.current = allowMic;
    if (allowMic) {
      shouldStreamAudioRef.current = true;
    }
  };

  // Set up continuous audio streaming (not tied to button clicks)
  const setupContinuousAudioStream = useCallback(
    async (session: RealtimeSession) => {
      try {
        // Get audio stream
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 24000, // Realtime API requires 24kHz
            echoCancellation: true,
            noiseSuppression: true,
          },
        });

        audioStreamRef.current = stream;

        // Set up audio capture and streaming
        await setupAudioCapture(stream, session);
      } catch (err) {
        console.error("Error setting up continuous audio stream:", err);
        setError(
          err instanceof Error ? err.message : "Failed to access microphone"
        );
      }
    },
    []
  );

  const fetchEphemeralKey = useCallback(async () => {
    try {
      const response = await fetch("/api/realtime-session", {
        method: "POST",
      });

      const data = (await response.json().catch(() => ({}))) as {
        clientSecret?: string;
        client_secret?: { value?: string };
        expiresAt?: number;
        error?: string;
      };

      if (!response.ok) {
        const message =
          typeof data?.error === "string"
            ? data.error
            : `Failed to obtain realtime session key (status ${response.status})`;
        throw new Error(message);
      }

      const secret =
        typeof data?.clientSecret === "string"
          ? data.clientSecret
          : data?.client_secret?.value;

      if (!secret) {
        throw new Error("Realtime session response missing clientSecret");
      }

      return {
        key: secret,
        expiresAt:
          typeof data?.expiresAt === "number" ? data.expiresAt : undefined,
      };
    } catch (err) {
      console.error("Failed to fetch realtime client secret:", err);
      throw err instanceof Error
        ? err
        : new Error("Failed to fetch realtime client secret");
    }
  }, []);

  // Connect session and set up continuous audio streaming
  const connectSessionAndSetupAudio = useCallback(
    async (session: RealtimeSession) => {
      try {
        setError(null);
        const { key } = await fetchEphemeralKey();

        await session.connect({ apiKey: key });
        console.log(
          "[Realtime] Session connected, VAD active - listening for speech"
        );
        setStatus("idle"); // Connected, listening (VAD active on server)

        await setupContinuousAudioStream(session);
      } catch (err) {
        console.error("Error connecting session:", err);
        setError(
          err instanceof Error ? err.message : "Failed to connect session"
        );
        setStatus("idle");
      }
    },
    [fetchEphemeralKey, setupContinuousAudioStream]
  );

  // Start recording - now a no-op since session auto-connects and streams continuously
  // Kept for interface compatibility
  const startRecording = useCallback(async () => {
    // Session should already be connected and streaming audio continuously
    // Just ensure session is initialized
    const session = sessionRef.current;
    if (!session) {
      throw new Error("Session not initialized");
    }

    // If audio stream not active, try to set it up
    if (!audioStreamRef.current) {
      await setupContinuousAudioStream(session);
    }

    // Status is managed by history_updated events, not manually here
  }, [setupContinuousAudioStream]);

  // Set up audio capture and stream to session
  const setupAudioCapture = async (
    stream: MediaStream,
    session: RealtimeSession
  ) => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext ||
          (window as any).webkitAudioContext)({
          sampleRate: 24000,
        });
      }

      const audioContext = audioContextRef.current;
      console.log(
        "[Realtime] AudioContext sample rate:",
        audioContext.sampleRate
      );
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (event) => {
        const inputData = event.inputBuffer.getChannelData(0);
        if (inputData.length === 0) {
          return;
        }

        // Don't stream audio when we're in the middle of playing back agent audio
        if (!shouldStreamAudioRef.current) {
          return;
        }

        // Let server VAD handle speech detection - always send audio when streaming is enabled
        // Server VAD will determine when to create responses
        const int16Data = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i += 1) {
          const sample = Math.max(-1, Math.min(1, inputData[i]));
          int16Data[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        }
        session.sendAudio(int16Data.buffer);
      };

      source.connect(processor);
      processor.connect(audioContext.destination);
    } catch (err) {
      console.error("Error setting up audio capture:", err);
      throw err;
    }
  };

  // Stop recording and process - now becomes interrupt function
  // VAD handles turn detection automatically, so this is for interrupting agent
  const stopRecordingAndProcess = useCallback(async () => {
    try {
      setError(null);

      const session = sessionRef.current;
      if (session) {
        // Interrupt current agent response if any
        (session as any).interrupt?.();
        setStatus("idle"); // Return to listening state
      }

      shouldStreamAudioRef.current = true;

      // Audio stream continues (don't stop it - VAD needs it)
      // VAD on server handles turn detection automatically
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "An error occurred";
      setError(errorMessage);
      setStatus("idle");
    }
  }, []);

  // Stop conversation
  const stopConversation = useCallback(() => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    }

    stopRealtimeAudio();
    shouldStreamAudioRef.current = true;

    const session = sessionRef.current;
    if (session) {
      try {
        // Interrupt current response if any
        (session as any).interrupt?.();
      } catch (err) {
        // Ignore errors if session not connected
        console.warn("Error interrupting session:", err);
      }
    }

    setStatus("idle");
  }, []);

  // Cleanup function
  const cleanup = useCallback(() => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    }

    const session = sessionRef.current;
    if (session) {
      try {
        // Session cleanup - the SDK should handle disconnection
        // If there's a disconnect method, call it, otherwise the session will cleanup on unmount
        if (typeof (session as any).disconnect === "function") {
          (session as any).disconnect().catch(console.error);
        }
      } catch (err) {
        console.warn("Error disconnecting session:", err);
      }
    }

    if (metorialSessionRef.current) {
      metorialSessionRef.current.close().catch(console.error);
      metorialSessionRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close().catch(console.error);
      audioContextRef.current = null;
    }

    currentResponseIdRef.current = null;
    shouldStreamAudioRef.current = true;
    resumeMicAfterPlaybackRef.current = true;
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    status,
    messages,
    currentAssistantMessage,
    error,
    startRecording,
    stopRecordingAndProcess,
    stopConversation,
    isActive: status !== "idle",
  };
}
