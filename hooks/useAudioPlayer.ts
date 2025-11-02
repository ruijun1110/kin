import { useState, useRef, useCallback, useEffect } from "react";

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
  const hasUnlockedAudio = useRef(false);

  // Unlock audio context on first user interaction
  useEffect(() => {
    const unlockAudio = () => {
      if (hasUnlockedAudio.current) return;

      // Create a silent audio context to unlock audio playback
      // This must happen on user interaction to satisfy autoplay policy
      try {
        const audio = new Audio();
        audio.volume = 0.01;
        audio.muted = true;
        
        // Try to unlock - this will succeed if we're in a user interaction
        audio.play()
          .then(() => {
            audio.pause();
            audio.currentTime = 0;
            hasUnlockedAudio.current = true;
          })
          .catch(() => {
            // Ignore - we'll try again on next interaction
          });
      } catch {
        // Ignore - we'll unlock on first actual play attempt
      }
    };

    // Unlock on any user interaction (click, touch, keydown)
    const events = ['click', 'touchstart', 'keydown'];
    const handlers: Array<() => void> = [];
    
    events.forEach((event) => {
      const handler = () => {
        unlockAudio();
        document.removeEventListener(event, handler);
      };
      handlers.push(handler);
      document.addEventListener(event, handler, { once: true });
    });

    return () => {
      events.forEach((event, index) => {
        document.removeEventListener(event, handlers[index]);
      });
    };
  }, []);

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

        audio.onerror = (e) => {
          setIsPlaying(false);
          console.error("Audio playback error:", e);
          reject(new Error("Failed to play audio - check browser permissions"));
        };

        audio.onplay = () => setIsPlaying(true);
        audio.onpause = () => setIsPlaying(false);

        audio.play().catch((playError: any) => {
          setIsPlaying(false);
          
          // Check if it's an autoplay policy error
          if (
            playError?.name === "NotAllowedError" ||
            playError?.message?.includes("not allowed") ||
            playError?.message?.includes("permission")
          ) {
            const autoplayError = new Error(
              "Audio playback blocked. Please interact with the page first (click anywhere) to enable audio playback."
            );
            setError(autoplayError);
            reject(autoplayError);
          } else {
            const error =
              playError instanceof Error
                ? playError
                : new Error("Failed to play audio");
            setError(error);
            reject(error);
          }
        });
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
