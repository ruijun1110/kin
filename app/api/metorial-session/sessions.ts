// Shared in-memory session storage for Metorial sessions
// In production, consider using Redis or a database instead
export const sessions = new Map<string, any>();
