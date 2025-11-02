/**
 * Audio utility functions for handling audio conversion and formatting
 */

export interface AudioConversionOptions {
  sampleRate?: number;
  channels?: number;
}

/**
 * Convert audio blob to Uint8Array
 */
export async function audioBlobToUint8Array(blob: Blob): Promise<Uint8Array> {
  const arrayBuffer = await blob.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

/**
 * Check if MediaRecorder is supported in the browser
 */
export function isMediaRecorderSupported(): boolean {
  return typeof MediaRecorder !== "undefined";
}

/**
 * Get supported MIME types for MediaRecorder
 */
export function getSupportedMimeTypes(): string[] {
  const types = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
    "audio/wav",
  ];

  return types.filter((type) => {
    if (!isMediaRecorderSupported()) return false;
    return MediaRecorder.isTypeSupported(type);
  });
}

/**
 * Get the best available audio format for recording
 */
export function getBestAudioFormat(): string {
  const supported = getSupportedMimeTypes();
  return supported[0] || "audio/webm";
}
