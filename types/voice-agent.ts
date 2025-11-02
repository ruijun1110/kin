import type { Message } from "@ai-sdk/react";

export type VoiceAgentStatus =
  | "idle"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking";

export interface VoiceAgentInterface {
  status: VoiceAgentStatus;
  messages: Message[];
  currentAssistantMessage: string | null;
  error: string | null;
  startRecording: () => Promise<void>;
  stopRecordingAndProcess: () => Promise<void>;
  stopConversation: () => void;
  isActive: boolean;
}
