import { useState, useRef, useCallback } from "react";

interface UseAudioPlayerReturn {
  isPlaying: boolean;
  playAudio: (audioData: string | Blob) => Promise<void>;
  stopAudio: () => void;
  error: Error | null;
}

export function useAudioPlayer(): UseAudioPlayerReturn {
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playAudio = useCallback(async (audioData: string | Blob) => {
    try {
      setError(null);
      stopAudio(); // Stop any currently playing audio

      const audio = new Audio();

      if (typeof audioData === "string") {
        // Assume it's base64
        const base64Data = audioData.startsWith("data:")
          ? audioData
          : `data:audio/mpeg;base64,${audioData}`;
        audio.src = base64Data;
      } else {
        // Blob
        audio.src = URL.createObjectURL(audioData);
      }

      audioRef.current = audio;

      await new Promise<void>((resolve, reject) => {
        audio.onended = () => {
          setIsPlaying(false);
          if (audio.src.startsWith("blob:")) {
            URL.revokeObjectURL(audio.src);
          }
          resolve();
        };

        audio.onerror = () => {
          setIsPlaying(false);
          reject(new Error("Failed to play audio"));
        };

        audio.onplay = () => setIsPlaying(true);
        audio.onpause = () => setIsPlaying(false);

        audio.play().catch(reject);
      });
    } catch (err) {
      const error =
        err instanceof Error ? err : new Error("Failed to play audio");
      setError(error);
      setIsPlaying(false);
      throw error;
    }
  }, []);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      if (audioRef.current.src.startsWith("blob:")) {
        URL.revokeObjectURL(audioRef.current.src);
      }
      audioRef.current = null;
      setIsPlaying(false);
    }
  }, []);

  return {
    isPlaying,
    playAudio,
    stopAudio,
    error,
  };
}
