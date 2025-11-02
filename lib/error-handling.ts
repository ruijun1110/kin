/**
 * Error handling utilities for voice agent
 */

export interface VoiceAgentError {
  type: 'transcription' | 'generation' | 'speech' | 'recording' | 'permission' | 'network';
  message: string;
  originalError?: Error;
}

/**
 * Extract error message from various error types
 */
export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'An unknown error occurred';
}

/**
 * Check if error is a permission denied error
 */
export function isPermissionError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  return (
    message.includes('permission') ||
    message.includes('not allowed') ||
    message.includes('user denied')
  );
}

/**
 * Check if error is a network error
 */
export function isNetworkError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  return (
    message.includes('network') ||
    message.includes('fetch') ||
    message.includes('connection') ||
    message.includes('timeout')
  );
}

/**
 * Format error for user display
 */
export function formatErrorForUser(error: unknown): string {
  if (isPermissionError(error)) {
    return 'Microphone permission denied. Please enable microphone access in your browser settings.';
  }
  if (isNetworkError(error)) {
    return 'Network error. Please check your internet connection and try again.';
  }
  return extractErrorMessage(error);
}
