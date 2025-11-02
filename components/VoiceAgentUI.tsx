"use client";

import { useEffect, useState } from "react";
import { useVoiceAgent } from "@/hooks/useVoiceAgent";
import TypewriterText from "./TypewriterText";
import ResourcesPanel from "./ResourcesPanel";

export default function VoiceAgentUI() {
  const {
    status,
    messages,
    currentAssistantMessage,
    startRecording,
    stopRecordingAndProcess,
  } = useVoiceAgent();
  
  const [isResourcesOpen, setIsResourcesOpen] = useState(false);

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
  // Do not allow clicks during checkup (thinking/speaking)
  const handleShapeClick = async (e: React.MouseEvent) => {
    // Prevent clicks during AI turn (thinking, speaking, transcribing)
    // Only allow clicks when status is exactly "idle" or "recording"
    if (isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking" || !(status === "idle" || status === "recording")) {
      e.preventDefault();
      e.stopPropagation();
      return; // Ignore clicks during checkup/thinking/speaking
    }
    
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
      {/* Resources button - top right */}
      <button
        data-resources-button
        onClick={() => setIsResourcesOpen(!isResourcesOpen)}
        className="fixed top-4 right-4 z-30 p-3 bg-[#7A9CC6]/90 hover:bg-[#7A9CC6] rounded-lg shadow-lg transition-all duration-200 backdrop-blur-sm"
        aria-label="Open resources"
        style={{
          boxShadow: "0 2px 10px rgba(0, 0, 0, 0.2)",
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
      </button>

      {/* Resources panel */}
      <ResourcesPanel
        isOpen={isResourcesOpen}
        onClose={() => setIsResourcesOpen(false)}
      />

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
        onMouseDown={(e) => {
          if (isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking") {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onTouchStart={(e) => {
          if (isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking") {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        disabled={isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking"}
        aria-disabled={isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking"}
        tabIndex={isUserTurn ? 0 : -1}
        className={`
          rounded-full
          ${
            isUserTurn && status !== "thinking"
              ? "cursor-pointer hover:opacity-90"
              : "cursor-not-allowed opacity-75"
          }
          focus:outline-none focus:ring-4 focus:ring-offset-4 focus:ring-[#7A9CC6]/50
          disabled:opacity-75 disabled:cursor-not-allowed
          transition-all duration-500 ease-in-out
          z-20
          ${
            isSpeaking
              ? "w-[100px] h-[100px] fixed bottom-[80px] left-1/2"
              : "w-[200px] h-[200px]"
          }
          ${getAnimationClass()}
          ${isAgentTurn || status === "thinking" ? "!pointer-events-none" : ""}
        `}
        style={{
          backgroundColor: "#7A9CC6", // Consistent soft blue-gray color
          touchAction: isAgentTurn || status === "thinking" ? "none" : "manipulation", // Disable touch during agent turn
          minWidth: isSpeaking ? "100px" : "200px",
          minHeight: isSpeaking ? "100px" : "200px",
          WebkitTapHighlightColor: "transparent", // Remove tap highlight on mobile
          pointerEvents: isAgentTurn || status === "thinking" || status === "transcribing" || status === "speaking" ? "none" : "auto", // Prevent clicks during checkup
          userSelect: isAgentTurn ? "none" : "auto", // Prevent text selection during agent turn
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
