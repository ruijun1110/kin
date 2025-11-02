import { Metorial } from "@metorial/sdk";

/**
 * Get or create Metorial client instance
 * Lazy initialization to avoid errors when METORIAL_API_KEY is not set
 * Only call this when you've verified METORIAL_API_KEY is configured
 */
let metorialInstance: Metorial | null = null;

export function getMetorial(): Metorial {
  if (!metorialInstance) {
    const apiKey = process.env.METORIAL_API_KEY!;

    if (!apiKey) {
      throw new Error(
        "METORIAL_API_KEY or NEXT_PUBLIC_METORIAL_API_KEY is not set. " +
          "For server-side: use METORIAL_API_KEY. " +
          "For client-side: use NEXT_PUBLIC_METORIAL_API_KEY (note: this exposes the key to the browser)."
      );
    }

    // console.log("[Metorial] Initializing Metorial client", {
    //   //   usingPublicKey: process.env.NEXT_PUBLIC_METORIAL_API_KEY,
    //   usingPublicKey:
    //     "metorial_sk_GlqIZIpf5QPfOaHbK8PPEw5HAETpXajVDS1cK13pKP6DeGfN9wWsbguf3kst4bnX7G6OgTddJPq0hGQhkrWQVzwyi66DZo7ZT3v1",
    //   usingServerKey:
    //     "metorial_sk_GlqIZIpf5QPfOaHbK8PPEw5HAETpXajVDS1cK13pKP6DeGfN9wWsbguf3kst4bnX7G6OgTddJPq0hGQhkrWQVzwyi66DZo7ZT3v1",
    //   // process.env.METORIAL_API_KEY &&
    //   // process.env.NEXT_PUBLIC_METORIAL_API_KEY,
    // });

    metorialInstance = new Metorial({
      apiKey,
    });
  }
  return metorialInstance;
}
