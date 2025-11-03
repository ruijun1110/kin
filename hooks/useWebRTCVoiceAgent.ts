"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { Message } from "@ai-sdk/react";
import type { VoiceAgentStatus } from "@/types/voice-agent";
import {
  RealtimeAgent,
  RealtimeSession,
  OpenAIRealtimeWebRTC,
} from "@openai/agents/realtime";
import { convertMetorialToolToRealtimeAgentTool } from "@/lib/metorial-agents-sdk";
import { handleToolCall } from "@/lib/tool-handlers";

export interface UseWebRTCVoiceAgentReturn {
  status: VoiceAgentStatus;
  messages: Message[];
  currentAssistantMessage: string | null;
  error: string | null;
  startRecording: () => Promise<void>;
  stopRecordingAndProcess: () => Promise<void>;
  stopConversation: () => void;
  isActive: boolean;
}

export function useWebRTCVoiceAgent(): UseWebRTCVoiceAgentReturn {
  const [status, setStatus] = useState<VoiceAgentStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [currentAssistantMessage, setCurrentAssistantMessage] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<Message[]>([]);

  // RealtimeSession refs
  const agentRef = useRef<RealtimeAgent | null>(null);
  const sessionRef = useRef<RealtimeSession | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const isInitializingRef = useRef<boolean>(false);

  // Audio and media refs (keep for WebRTC audio handling)
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // State tracking refs (keep simpler patterns)
  const currentTranscriptRef = useRef<string>("");
  const currentResponseIdRef = useRef<string | null>(null);

  // Fetch ephemeral API key for RealtimeSession connection
  const fetchEphemeralKey = useCallback(async () => {
    try {
      const response = await fetch("/api/realtime-session", {
        method: "POST",
      });

      const data = (await response.json().catch(() => ({}))) as {
        value?: string; // OpenAI API returns "value" at root level
        expires_at?: number;
        clientSecret?: string; // Legacy format support
        client_secret?: { value?: string; expires_at?: number } | string;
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

      // OpenAI API returns "value" at root level (not nested in client_secret)
      const secret =
        typeof data?.value === "string"
          ? data.value
          : typeof data?.clientSecret === "string"
          ? data.clientSecret
          : typeof data?.client_secret === "string"
          ? data.client_secret
          : data?.client_secret?.value;

      if (!secret) {
        console.error("[WebRTC] Response structure missing secret:", {
          hasValue: !!data?.value,
          hasClientSecret: !!data?.clientSecret,
          hasClient_secret: !!data?.client_secret,
          fullDataKeys: Object.keys(data || {}),
        });
        throw new Error("Realtime session response missing clientSecret");
      }

      return {
        key: secret,
        expiresAt:
          typeof data?.expires_at === "number"
            ? data.expires_at
            : typeof data?.expiresAt === "number"
            ? data.expiresAt
            : typeof data?.client_secret === "object" &&
              typeof data?.client_secret?.expires_at === "number"
            ? data.client_secret.expires_at
            : undefined,
      };
    } catch (err) {
      console.error("[WebRTC] Failed to fetch realtime client secret:", err);
      throw err instanceof Error
        ? err
        : new Error("Failed to fetch realtime client secret");
    }
  }, []);

  // Set up session event handlers
  const setupSessionHandlers = useCallback((session: RealtimeSession) => {
    // Handle transport events (replaces data channel message handling)
    session.on("transport_event", (event: any) => {
      if (!event || typeof event !== "object") {
        return;
      }

      // Debug: Log all events to understand what's happening
      if (
        event.type?.includes("speech") ||
        event.type?.includes("audio") ||
        event.type?.includes("response") ||
        event.type?.includes("conversation")
      ) {
        console.log("[WebRTC] Event received:", {
          type: event.type,
          hasResponse: !!event.response,
          hasResponseId: !!event.response_id,
          responseId: event.response?.id || event.response_id,
        });
      }

      // Log tool-related events for debugging Metorial tools
      if (
        event.type?.includes("tool") ||
        event.item?.type === "tool_call" ||
        event.part?.type === "tool_call"
      ) {
        console.log("🔧 [WebRTC] Tool-related event:", {
          eventType: event.type,
          toolName:
            event.item?.tool_call?.name || event.part?.name || event.item?.name,
          toolCallId: event.item?.tool_call_id || event.item?.tool_call?.id,
        });
      }

      switch (event.type) {
        case "input_audio_buffer.speech_started":
          console.log("[WebRTC] Speech started detected");
          setStatus("recording");
          break;

        case "input_audio_buffer.speech_stopped":
          console.log("[WebRTC] Speech stopped detected");
          setStatus("thinking");
          break;

        case "response.created": {
          const responseId = event.response?.id || null;
          console.log("[WebRTC] Response created:", {
            responseId,
            previousResponseId: currentResponseIdRef.current,
          });
          currentResponseIdRef.current = responseId;
          setCurrentAssistantMessage("");
          currentTranscriptRef.current = "";
          setStatus("thinking");
          break;
        }

        case "response.output_audio_transcript.delta": {
          const responseId = event.response_id || event.response?.id;
          if (
            responseId &&
            currentResponseIdRef.current &&
            responseId === currentResponseIdRef.current
          ) {
            const delta = event.delta || "";
            if (delta) {
              currentTranscriptRef.current += delta;
              setCurrentAssistantMessage(currentTranscriptRef.current);
              setStatus("speaking");
            }
          }
          break;
        }

        case "response.output_audio_transcript.done": {
          const responseId = event.response_id || event.response?.id;
          if (
            responseId &&
            currentResponseIdRef.current &&
            responseId === currentResponseIdRef.current
          ) {
            const transcript = event.transcript || "";
            if (transcript) {
              currentTranscriptRef.current = transcript;
              setCurrentAssistantMessage(transcript);
              setMessages((prev) => [
                ...prev,
                {
                  id: `assistant-${responseId}`,
                  role: "assistant",
                  content: transcript,
                },
              ]);
            }
          }
          break;
        }

        case "response.done":
        case "response.completed": {
          const responseId = event.response?.id || null;
          if (
            responseId &&
            currentResponseIdRef.current &&
            responseId === currentResponseIdRef.current
          ) {
            currentResponseIdRef.current = null;
            currentTranscriptRef.current = "";
          }
          break;
        }

        case "response.error": {
          setError(event.error?.message || "Response error occurred");
          currentResponseIdRef.current = null;
          currentTranscriptRef.current = "";
          setCurrentAssistantMessage(null);
          setStatus("idle");
          break;
        }

        case "conversation.item.input_audio_transcription.completed": {
          const transcription = event.transcript || "";
          console.log("[WebRTC] Input transcription completed:", {
            transcript: transcription.substring(0, 50) + "...",
            length: transcription.length,
          });
          if (transcription) {
            setMessages((prev) => [
              ...prev,
              {
                id: `user-${Date.now()}`,
                role: "user",
                content: transcription,
              },
            ]);
          }
          break;
        }

        case "conversation.item.input_audio_transcription.failed": {
          const errorMessage = event.error?.message || "";
          const isRateLimit =
            errorMessage.includes("429") ||
            errorMessage.includes("Too Many Requests");

          console.error("[WebRTC] Input transcription failed:", {
            error: event.error,
            errorMessage,
            errorCode: event.error?.code,
            itemId: event.item_id,
            isRateLimit,
          });

          if (isRateLimit) {
            setError(
              "Rate limit exceeded: OpenAI transcription service is temporarily rate-limited. " +
                "Please wait a moment and try speaking again, or check your OpenAI API usage limits."
            );
          } else {
            setError(
              event.error?.message || "Failed to transcribe audio input"
            );
          }
          setStatus("idle");
          break;
        }

        case "response.output_item.added": {
          if (event.item?.type === "tool_call") {
            const toolName = event.item?.tool_call?.name || event.item?.name;
            console.log("🔨 [WebRTC] Tool call detected:", {
              toolName,
              toolCallId: event.item?.tool_call_id || event.item?.tool_call?.id,
              source: "output_item.added",
            });
            handleToolCall(event);
          }
          break;
        }

        case "response.content_part.added": {
          if (event.part?.type === "tool_call") {
            const toolName = event.part?.name || event.part?.function?.name;
            console.log("🔨 [WebRTC] Tool call detected:", {
              toolName,
              toolCallId: event.part?.id,
              source: "content_part.added",
            });
            handleToolCall({ toolCall: event.part });
          }
          break;
        }

        case "response.required": {
          if (
            event.required?.type === "function" ||
            event.required?.type === "tool_call"
          ) {
            console.log("🔨 [WebRTC] Tool call required:", {
              toolName: event.required?.name,
              source: "response.required",
            });
            handleToolCall(event);
          }
          break;
        }

        case "conversation.item.output_item.done": {
          if (event.item?.type === "tool_call" || event.item?.tool_call) {
            const toolName = event.item?.tool_call?.name || event.item?.name;
            console.log("✅ [WebRTC] Tool call completed:", {
              toolName,
              toolCallId: event.item?.tool_call_id || event.item?.tool_call?.id,
            });
          }
          break;
        }

        default: {
          // Log unhandled events for debugging (except common delta/transcript events)
          if (
            !event.type?.includes("delta") &&
            !event.type?.includes("transcript") &&
            !event.type?.includes("audio") &&
            event.type !== "conversation.item.created" &&
            event.type !== "session.created"
          ) {
            console.log("[WebRTC] Unhandled event type:", event.type);
          }
          break;
        }
      }
    });

    // Handle audio events directly from session (WebRTC transport emits these)
    session.on("audio", (audioData: any) => {
      console.log("[WebRTC] Audio data received:", {
        hasData: !!audioData?.data,
        dataSize: audioData?.data?.byteLength,
        responseId: audioData?.response_id,
      });
      // Audio is automatically routed to audioElement by WebRTC transport
      if (currentResponseIdRef.current) {
        setStatus("speaking");
      }
    });

    session.on("audio_start", () => {
      console.log("[WebRTC] Audio playback started");
      setStatus("speaking");
    });

    session.on("audio_stopped", () => {
      console.log("[WebRTC] Audio playback stopped");
      if (!currentResponseIdRef.current) {
        setStatus("idle");
      }
    });

    // Handle session errors
    session.on("error", (err: any) => {
      // Log full error structure for debugging
      console.error("[WebRTC] Session error:", {
        error: err,
        errorType: typeof err,
        hasNestedError: !!err?.error,
        nestedErrorType: typeof err?.error,
        directMessage: err?.message,
        nestedMessage: err?.error?.message,
      });

      // Error structure can be:
      // - Direct error object: { message: "..." }
      // - Nested error object: { type: "error", error: { message: "..." } }
      // - Transport event: { type: "error", error: Error }
      const errorMessage =
        err?.message ||
        err?.error?.message ||
        (err?.error instanceof Error ? err.error.message : undefined) ||
        (typeof err?.error === "string" ? err.error : undefined) ||
        (err?.error?.code
          ? `Error ${err.error.code}: ${
              err.error.message || err.error.type || "Unknown error"
            }`
          : undefined) ||
        (err?.type === "error" ? "Session connection error" : undefined) ||
        JSON.stringify(err?.error || err, null, 2) ||
        "Session error occurred";

      setError(errorMessage);
      setStatus("idle");
    });
  }, []);

  // Initialize RealtimeAgent with Metorial tools
  useEffect(() => {
    let isMounted = true;

    async function initializeAgent() {
      // Prevent duplicate initialization (React strict mode in dev causes double mount)
      if (isInitializingRef.current || agentRef.current) {
        console.log(
          "[WebRTC] Already initialized or initialization in progress, skipping...",
          {
            isInitializing: isInitializingRef.current,
            hasAgent: !!agentRef.current,
          }
        );
        return;
      }
      isInitializingRef.current = true;

      try {
        console.log("[WebRTC] Starting agent initialization...", {
          timestamp: new Date().toISOString(),
        });

        // Check if Metorial is configured
        // Note: NEXT_PUBLIC_ prefix required for client-side env vars
        // METORIAL_API_KEY is not accessible client-side (server-only secret)
        // Tool definitions are fetched from server-side API endpoint
        const serverDeploymentId =
          process.env.NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID;

        console.log("[WebRTC] Metorial config check:", {
          hasServerDeploymentId: !!serverDeploymentId,
          serverDeploymentId,
          note: "METORIAL_API_KEY checked server-side via getMetorial()",
        });

        const hasMetorialConfig = Boolean(serverDeploymentId);

        if (!hasMetorialConfig) {
          console.warn("⚠️ [WebRTC] NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID is not set - tools will NOT be available!");
          console.warn("   To enable MCP tools, set NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID in your .env file");
          console.warn("   Example: NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID=your-deployment-id");
        }

        console.log("[WebRTC] Has Metorial config:", hasMetorialConfig);

        let agentTools: any[] = [];

        // Get user media and create audio element for WebRTC transport
        console.log("[WebRTC] Requesting microphone access...");
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        console.log("[WebRTC] Microphone access granted, tracks:", {
          audioTracks: mediaStream.getAudioTracks().length,
          trackIds: mediaStream.getAudioTracks().map((t) => t.id),
          enabled: mediaStream.getAudioTracks().map((t) => t.enabled),
        });
        mediaStreamRef.current = mediaStream;

        const audioElement = document.createElement("audio");
        audioElement.autoplay = true;
        audioElementRef.current = audioElement;

        // Set up audio track ended listener
        // Note: Audio track will be available after WebRTC connection is established
        // We'll set this up in a separate effect or after connection

        const createSession = (agent: RealtimeAgent) => {
          // Create WebRTC transport with media stream and audio element
          const transport = new OpenAIRealtimeWebRTC({
            mediaStream,
            audioElement,
          });

          return new RealtimeSession(agent, {
            model: "gpt-realtime-mini",
            config: {
              turnDetection: {
                type: "server_vad",
                // Note: 'eagerness' parameter is not supported for WebRTC transport
                // It's only valid for WebSocket transport
                createResponse: true,
                interruptResponse: true,
                threshold: 0.75,
                silenceDurationMs: 900,
                prefixPaddingMs: 250,
                idleTimeoutMs: 6000,
              },
              // Enable input audio transcription so the server can transcribe user speech
              inputAudioTranscription: {
                model: "whisper-1",
              },
            },
            transport,
          });
        };

        // Initialize Metorial if configured
        if (hasMetorialConfig) {
          console.log(
            "[WebRTC] Initializing Metorial session via server API..."
          );
          try {
            // Final check before making API call to prevent duplicate requests
            if (!isMounted || sessionIdRef.current) {
              console.warn(
                "[WebRTC] Skipping Metorial API call - already have sessionId or unmounted",
                {
                  hasSessionId: !!sessionIdRef.current,
                  isMounted,
                }
              );
              return;
            }

            // Call server-side API to initialize Metorial session
            const response = await fetch("/api/metorial-session", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                serverDeploymentId: serverDeploymentId,
              }),
            });

            if (!response.ok) {
              const errorData = await response.json().catch(() => ({}));
              throw new Error(
                errorData.message ||
                  `Failed to initialize Metorial session: ${response.status}`
              );
            }

            const data = await response.json();
            const { sessionId, tools: metorialTools } = data;

            if (!sessionId || !metorialTools) {
              throw new Error(
                "Invalid response from Metorial session API: missing sessionId or tools"
              );
            }

            sessionIdRef.current = sessionId;

            console.log(
              "🔧 [WebRTC] Metorial session initialized with tools:",
              {
                sessionId,
                toolCount: metorialTools.length,
                toolNames: metorialTools.map((t: any) => t.name),
              }
            );

            // Convert Metorial tools to RealtimeAgent tools
            // Pass serverDeploymentId for stateless tool execution
            if (!serverDeploymentId) {
              throw new Error(
                "serverDeploymentId is required for Metorial tools"
              );
            }

            for (const toolDef of metorialTools) {
              try {
                const realtimeTool = convertMetorialToolToRealtimeAgentTool(
                  toolDef.name,
                  toolDef,
                  serverDeploymentId
                );
                agentTools.push(realtimeTool);
                console.log(
                  `✅ [WebRTC] Converted Metorial tool: "${toolDef.name}"`
                );
              } catch (toolError) {
                console.error(
                  `❌ [WebRTC] Error converting Metorial tool "${toolDef.name}":`,
                  toolError
                );
              }
            }

            console.log(
              `🔧 [WebRTC] Total tools registered: ${agentTools.length}`
            );

            if (agentTools.length === 0) {
              console.warn(
                "⚠️ [WebRTC] No tools were registered! Metorial session may not have provided tools."
              );
            }

            // Create RealtimeAgent with tools
            const agent = new RealtimeAgent({
              name: "Voice Assistant",
              instructions:
                "You are a helpful, friendly, and conversational AI assistant.",
              tools: agentTools,
            });

            console.log(
              `✅ [WebRTC] RealtimeAgent created with ${agentTools.length} tool(s)`
            );

            // Create RealtimeSession with WebRTC transport
            const session = createSession(agent);

            if (isMounted) {
              agentRef.current = agent;
              sessionRef.current = session;

              // Set up event handlers
              setupSessionHandlers(session);

              // Connect session
              await connectSession(session);
            }
          } catch (metorialError) {
            console.error(
              "❌ [WebRTC] Metorial initialization error:",
              metorialError
            );
            console.warn(
              "⚠️ [WebRTC] Falling back to realtime agent without Metorial tools"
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

              await connectSession(session);
            }
          }
        } else {
          // No Metorial, create agent without tools
          console.log(
            "[WebRTC] No Metorial config - creating agent without tools"
          );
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

            await connectSession(session);
          }
        }
      } catch (err) {
        console.error("[WebRTC] Failed to initialize RealtimeAgent:", err);
        if (isMounted) {
          setError(
            err instanceof Error ? err.message : "Failed to initialize agent"
          );
        }
      } finally {
        // Only reset flag if component is still mounted and no agent was created
        if (isMounted && !agentRef.current) {
          isInitializingRef.current = false;
        }
      }
    }

    // Only initialize if not already initializing and no agent exists
    if (!isInitializingRef.current && !agentRef.current) {
      initializeAgent();
    } else {
      console.log(
        "[WebRTC] Skipping initialization - already in progress or agent exists"
      );
    }

    return () => {
      isMounted = false;
      isInitializingRef.current = false;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connect session helper
  const connectSession = useCallback(
    async (session: RealtimeSession) => {
      try {
        setError(null);
        console.log("[WebRTC] Fetching ephemeral key...");
        const { key } = await fetchEphemeralKey();
        console.log("[WebRTC] Ephemeral key received, connecting session...");

        await session.connect({ apiKey: key });
        console.log("[WebRTC] Session connected successfully");
        setStatus("idle");

        // Set up audio track ended listener after connection
        // OpenAIRealtimeWebRTC transport automatically routes audio to audioElement
        // We just need to track when audio ends for status management
        if (audioElementRef.current) {
          console.log("[WebRTC] Setting up audio element tracking...");
          // Listen for when audio stream ends (track ended event)
          // Access transport's peer connection if available to set up track listener
          const transport = (session as any).transport;
          console.log("[WebRTC] Transport object:", {
            hasTransport: !!transport,
            transportType: typeof transport,
            transportKeys: transport ? Object.keys(transport) : [],
          });

          // Wait a bit for peer connection to be established
          setTimeout(() => {
            if (transport) {
              // Try multiple ways to access peer connection
              const pc =
                (transport as any).peerConnection ||
                (transport as any).pc ||
                (transport as any)._peerConnection;

              if (pc) {
                console.log(
                  "[WebRTC] Peer connection found, setting up track listener"
                );
                console.log(
                  "[WebRTC] Peer connection state:",
                  pc.connectionState
                );

                // Check if track already exists
                pc.getReceivers().forEach((receiver: RTCRtpReceiver) => {
                  const track = receiver.track;
                  if (track && track.kind === "audio") {
                    console.log("[WebRTC] Found existing audio track");
                    audioTrackRef.current = track as MediaStreamTrack;
                  }
                });

                // Only set ontrack if not already set
                if (!pc.ontrack) {
                  pc.ontrack = (e: RTCTrackEvent) => {
                    console.log("[WebRTC] New track received:", {
                      trackKind: e.track.kind,
                      streamCount: e.streams.length,
                    });
                    const audioTrack = e.streams[0]?.getAudioTracks()?.[0];
                    if (audioTrack) {
                      console.log("[WebRTC] Audio track set up");
                      audioTrackRef.current = audioTrack;
                      audioTrack.addEventListener("ended", () => {
                        console.log("[WebRTC] Audio track ended");
                        if (!currentResponseIdRef.current) {
                          setStatus("idle");
                          setCurrentAssistantMessage(null);
                        }
                      });
                    }
                  };
                }
              } else {
                console.warn(
                  "[WebRTC] Peer connection not found in transport",
                  {
                    transportKeys: Object.keys(transport),
                  }
                );
              }
            }
          }, 100);
        } else {
          console.warn("[WebRTC] Audio element not found");
        }
      } catch (err) {
        console.error("[WebRTC] Error connecting session:", err);
        setError(
          err instanceof Error ? err.message : "Failed to connect session"
        );
        setStatus("idle");
      }
    },
    [fetchEphemeralKey]
  );

  // Start recording - ensure session is ready
  const startRecording = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) {
      throw new Error("Session not initialized");
    }

    // Session should already be connected and streaming audio continuously
    // Just ensure media stream is active
    if (!mediaStreamRef.current) {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      mediaStreamRef.current = stream;
    }
  }, []);

  // Stop recording and process - interrupt current response
  const stopRecordingAndProcess = useCallback(async () => {
    try {
      const session = sessionRef.current;
      if (session) {
        // Interrupt current agent response if any
        (session as any).interrupt?.();
      }
      currentResponseIdRef.current = null;
      currentTranscriptRef.current = "";
      setCurrentAssistantMessage(null);
      setStatus("idle");
    } catch (err) {
      console.error("[WebRTC] Error interrupting:", err);
      setError(err instanceof Error ? err.message : "Failed to interrupt");
    }
  }, []);

  // Cleanup function
  const cleanup = useCallback(async () => {
    // Stop media stream
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    // Cleanup audio element
    if (audioElementRef.current) {
      audioElementRef.current.pause();
      audioElementRef.current.srcObject = null;
      audioElementRef.current = null;
    }

    // Disconnect session
    const session = sessionRef.current;
    if (session) {
      try {
        if (typeof (session as any).disconnect === "function") {
          (session as any).disconnect().catch(console.error);
        }
        // Also try interrupt method
        (session as any).interrupt?.();
      } catch (err) {
        console.warn("[WebRTC] Error disconnecting session:", err);
      }
    }

    // Close Metorial session on server
    if (sessionIdRef.current) {
      try {
        fetch(`/api/metorial-session?sessionId=${sessionIdRef.current}`, {
          method: "DELETE",
        }).catch(console.error);
        sessionIdRef.current = null;
      } catch (cleanupError) {
        console.warn(
          "[WebRTC] Error cleaning up Metorial session:",
          cleanupError
        );
      }
    }

    // Reset refs
    audioTrackRef.current = null;
    currentResponseIdRef.current = null;
    currentTranscriptRef.current = "";
  }, []);

  // Stop conversation completely
  const stopConversation = useCallback(() => {
    cleanup();
    setStatus("idle");
    setCurrentAssistantMessage(null);
    setError(null);
  }, [cleanup]);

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
