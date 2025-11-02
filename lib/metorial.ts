import { Metorial } from "@metorial/sdk";

/**
 * Get or create Metorial client instance
 * Lazy initialization to avoid errors when METORIAL_API_KEY is not set
 * Only call this when you've verified METORIAL_API_KEY is configured
 */
let metorialInstance: Metorial | null = null;

export function getMetorial(): Metorial {
  if (!metorialInstance) {
    const apiKey = process.env.METORIAL_API_KEY;
    if (!apiKey) {
      throw new Error(
        "METORIAL_API_KEY is not set. Please configure it in your environment variables."
      );
    }
    metorialInstance = new Metorial({
      apiKey,
    });
  }
  return metorialInstance;
}
