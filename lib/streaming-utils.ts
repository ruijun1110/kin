/**
 * Utilities for streaming text and generating TTS in chunks
 */

/**
 * Split text into sentences for chunked TTS generation
 */
export function splitIntoSentences(text: string): string[] {
  // Split by sentence-ending punctuation, but preserve it
  const sentenceEndings = /([.!?]+)\s+/g;
  const sentences: string[] = [];
  let lastIndex = 0;
  let match;

  while ((match = sentenceEndings.exec(text)) !== null) {
    const sentence = text.slice(lastIndex, match.index + match[1].length).trim();
    if (sentence) {
      sentences.push(sentence);
    }
    lastIndex = match.index + match[0].length;
  }

  // Add remaining text
  const remaining = text.slice(lastIndex).trim();
  if (remaining) {
    sentences.push(remaining);
  }

  return sentences.length > 0 ? sentences : [text];
}

/**
 * Split text into chunks of approximately maxLength, respecting word boundaries
 */
export function splitIntoChunks(text: string, maxLength: number = 200): string[] {
  const words = text.split(' ');
  const chunks: string[] = [];
  let currentChunk = '';

  for (const word of words) {
    if ((currentChunk + word).length <= maxLength) {
      currentChunk += (currentChunk ? ' ' : '') + word;
    } else {
      if (currentChunk) {
        chunks.push(currentChunk);
      }
      currentChunk = word;
    }
  }

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  return chunks.length > 0 ? chunks : [text];
}

/**
 * Collect streaming text chunks and detect sentence boundaries
 */
export class StreamingTextCollector {
  private buffer: string = '';
  private completeSentences: string[] = [];

  append(chunk: string): string[] {
    this.buffer += chunk;
    const sentences = splitIntoSentences(this.buffer);
    
    // If we have complete sentences (more than what we've already emitted)
    if (sentences.length > this.completeSentences.length + 1) {
      // Emit all but the last (which might be incomplete)
      const newSentences = sentences.slice(this.completeSentences.length, -1);
      this.completeSentences = sentences.slice(0, -1);
      this.buffer = sentences[sentences.length - 1];
      return newSentences;
    }
    
    return [];
  }

  getBuffer(): string {
    return this.buffer;
  }

  flush(): string {
    const remaining = this.buffer;
    this.buffer = '';
    return remaining;
  }
}
