"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { Message } from "@ai-sdk/react";
import type { VoiceAgentStatus } from "@/types/voice-agent";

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

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const currentTranscriptRef = useRef<string>("");
  const currentResponseIdRef = useRef<string | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);

  // Start WebRTC session - exactly like testing page
  const startRecording = useCallback(async () => {
    try {
      setError(null);

      // Create a peer connection
      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      // Set up to play remote audio from the model
      const audioElement = document.createElement("audio");
      audioElement.autoplay = true;
      audioElementRef.current = audioElement;

      pc.ontrack = (e) => {
        audioElement.srcObject = e.streams[0];

        // Track the audio track to detect when it ends
        const audioTrack = e.streams[0]?.getAudioTracks()?.[0];
        if (audioTrack) {
          audioTrackRef.current = audioTrack;

          audioTrack.addEventListener("ended", () => {
            console.log("[WebRTC] Audio track ended");
            // Only transition to idle if no new response is active
            if (!currentResponseIdRef.current) {
              setStatus("idle");
              setCurrentAssistantMessage(null);
            }
          });
        }
      };

      // Add local audio track for microphone input in the browser
      const ms = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      pc.addTrack(ms.getTracks()[0]);

      // Set up data channel for sending and receiving events
      const dc = pc.createDataChannel("oai-events");
      dataChannelRef.current = dc;

      // Listen for server events
      dc.addEventListener("open", () => {
        console.log("[WebRTC] Data channel opened");
        setStatus("idle");
      });

      dc.addEventListener("message", (e) => {
        try {
          const event = JSON.parse(e.data);
          console.log("[WebRTC] Received event:", event.type);

          // Handle different event types
          switch (event.type) {
            case "input_audio_buffer.speech_started":
              setStatus("recording");
              break;

            case "input_audio_buffer.speech_stopped":
              setStatus("thinking");
              break;

            case "response.created": {
              const responseId = event.response?.id || null;
              console.log("[WebRTC] Response created:", responseId);
              // New response starting - clear previous response state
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
                console.log(
                  "[WebRTC] Response done, clearing response ID but keeping audio playing"
                );
                // Clear response tracking but keep status as "speaking" while audio plays
                currentResponseIdRef.current = null;
                currentTranscriptRef.current = "";
                // Don't reset status or clear message - let audio track ended event handle that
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
          }
        } catch (err) {
          console.error("[WebRTC] Error parsing event:", err);
        }
      });

      dc.addEventListener("error", (e) => {
        console.error("[WebRTC] Data channel error:", e);
        setError("Data channel error occurred");
      });

      // Start the session using the Session Description Protocol (SDP)
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const sdpResponse = await fetch("/api/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });

      if (!sdpResponse.ok) {
        throw new Error("Failed to establish session");
      }

      const answerSdp = await sdpResponse.text();
      const answer: RTCSessionDescriptionInit = {
        type: "answer",
        sdp: answerSdp,
      };

      await pc.setRemoteDescription(answer);
      console.log("[WebRTC] Session established successfully");
    } catch (err) {
      console.error("[WebRTC] Error starting session:", err);
      setError(err instanceof Error ? err.message : "Unknown error occurred");
    }
  }, []);

  // Stop recording and process - for WebRTC this can trigger an interrupt
  const stopRecordingAndProcess = useCallback(async () => {
    try {
      const dc = dataChannelRef.current;
      if (dc && dc.readyState === "open") {
        const interruptEvent = {
          type: "response.interrupt",
        };
        dc.send(JSON.stringify(interruptEvent));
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

  // Stop conversation completely
  const stopConversation = useCallback(() => {
    audioTrackRef.current = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (dataChannelRef.current) {
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }
    if (audioElementRef.current) {
      audioElementRef.current.pause();
      audioElementRef.current.srcObject = null;
      audioElementRef.current = null;
    }
    setStatus("idle");
    setCurrentAssistantMessage(null);
    setError(null);
  }, []);

  // Auto-start session on mount
  useEffect(() => {
    startRecording();
    return () => {
      stopConversation();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
