"use client";

import { useEffect } from "react";
import { useVoiceAgent } from "@/hooks/useVoiceAgent";
import TypewriterText from "./TypewriterText";

export default function VoiceAgentUI() {
  const {
    status,
    messages,
    currentAssistantMessage,
    startRecording,
    stopRecordingAndProcess,
  } = useVoiceAgent();

  // Determine if we're in user turn (idle, recording) or agent turn (processing, speaking)
  const isUserTurn = status === "idle" || status === "recording";
  const isAgentTurn =
    status === "transcribing" || status === "thinking" || status === "speaking";

  // Determine if shape should be at center or bottom
  const isSpeaking = status === "speaking";
  const isProcessing = status === "transcribing" || status === "thinking";

  // Debug logging
  useEffect(() => {
    console.log("[VoiceAgentUI] Render:", {
      status,
      isSpeaking,
      messagesCount: messages.length,
      currentAssistantMessage,
      hasMessages: messages.length > 0,
      assistantMessages: messages.filter((m) => m.role === "assistant").length,
    });
  }, [status, isSpeaking, messages, currentAssistantMessage]);

  // Get animation class based on status
  const getAnimationClass = () => {
    switch (status) {
      case "recording":
        return "pulse-listening";
      case "transcribing":
      case "thinking":
        return "pulse-processing";
      case "speaking":
        return "pulse-speaking";
      default:
        return "pulse-idle";
    }
  };

  // Get background gradient class based on turn
  const getBackgroundGradientClass = () => {
    if (isUserTurn) {
      return "bg-gradient-user-turn";
    } else {
      return "bg-gradient-agent-turn";
    }
  };

  // Handle shape click - start recording when idle, stop recording when recording
  const handleShapeClick = async () => {
    if (status === "idle") {
      await startRecording();
    } else if (status === "recording") {
      await stopRecordingAndProcess();
    }
  };

  return (
    <div
      className={`fixed inset-0 flex items-center justify-center overflow-hidden ${getBackgroundGradientClass()}`}
    >
      {/* Typewriter text - only show when speaking */}
      {isSpeaking && (
        <div className="absolute inset-0 fade-to-bottom" style={{ zIndex: 10 }}>
          <TypewriterText
            messages={messages}
            currentAssistantMessage={currentAssistantMessage}
            isSpeaking={isSpeaking}
          />
        </div>
      )}

      {/* Animated shape */}
      <button
        onClick={handleShapeClick}
        disabled={status !== "idle" && status !== "recording"}
        aria-disabled={status !== "idle" && status !== "recording"}
        tabIndex={status === "idle" || status === "recording" ? 0 : -1}
        className={`
          rounded-full
          ${
            status === "idle" || status === "recording"
              ? "cursor-pointer hover:opacity-90"
              : "cursor-default"
          }
          focus:outline-none focus:ring-4 focus:ring-offset-4 focus:ring-[#7A9CC6]/50
          disabled:opacity-100
          transition-all duration-500 ease-in-out
          z-20
          ${
            isSpeaking
              ? "w-[100px] h-[100px] fixed bottom-[80px] left-1/2"
              : "w-[200px] h-[200px]"
          }
          ${getAnimationClass()}
        `}
        style={{
          backgroundColor: "#7A9CC6", // Consistent soft blue-gray color
          touchAction: "manipulation", // Better touch handling
          minWidth: isSpeaking ? "100px" : "200px",
          minHeight: isSpeaking ? "100px" : "200px",
          WebkitTapHighlightColor: "transparent", // Remove tap highlight on mobile
          ...(isSpeaking
            ? {
                position: "fixed",
                bottom: "80px",
                left: "50%",
              }
            : {
                position: "absolute",
                top: "50%",
                left: "50%",
              }),
        }}
        aria-label={
          status === "idle"
            ? "Start recording"
            : status === "recording"
            ? "Recording"
            : status === "transcribing" || status === "thinking"
            ? "Processing"
            : "Speaking"
        }
      />
    </div>
  );
}
