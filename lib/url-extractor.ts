import { promises as fs } from 'fs';
import path from 'path';
import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';

const RESOURCES_FILE = path.join(process.cwd(), 'resources.txt');

/**
 * Normalize URL to a canonical form for deduplication (returns lowercase for comparison)
 */
function normalizeUrl(url: string): string {
  let normalized = url.trim();
  
  // Remove trailing punctuation that's likely not part of the URL
  normalized = normalized.replace(/[.,;:!?)]+(?![^()]*\))$/, '');
  // Remove trailing parentheses if they don't match opening ones
  if ((normalized.match(/\(/g) || []).length === (normalized.match(/\)/g) || []).length) {
    normalized = normalized.replace(/\)+$/, '');
  }
  
  // Normalize to https:// protocol (lowercase for comparison)
  normalized = normalized.toLowerCase();
  if (normalized.startsWith('http://')) {
    normalized = normalized.replace(/^http:\/\//, 'https://');
  } else if (normalized.startsWith('www.')) {
    normalized = 'https://' + normalized;
  } else if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
    // Domain-only URL, add https://
    normalized = 'https://' + normalized;
  }
  
  return normalized;
}

/**
 * Clean and normalize URL for saving (preserves casing where possible)
 */
function prepareUrlForSaving(url: string): string {
  let cleaned = url.trim();
  
  // Remove trailing punctuation that's likely not part of the URL
  cleaned = cleaned.replace(/[.,;:!?)]+(?![^()]*\))$/, '');
  // Remove trailing parentheses if they don't match opening ones
  if ((cleaned.match(/\(/g) || []).length === (cleaned.match(/\)/g) || []).length) {
    cleaned = cleaned.replace(/\)+$/, '');
  }
  
  // Normalize to https:// protocol
  if (cleaned.toLowerCase().startsWith('http://')) {
    cleaned = cleaned.replace(/^https?:\/\//i, 'https://');
  } else if (cleaned.toLowerCase().startsWith('www.')) {
    cleaned = 'https://' + cleaned;
  } else if (!cleaned.match(/^https?:\/\//i)) {
    // Domain-only URL, add https://
    cleaned = 'https://' + cleaned;
  }
  
  return cleaned;
}

/**
 * Extract URLs from text using regex
 */
export function extractUrls(text: string): string[] {
  // Match URLs (http://, https://, www., or domain patterns)
  // Pattern 1: http:// or https:// URLs (highest priority - most complete)
  const httpRegex = /https?:\/\/[^\s]+/gi;
  
  // Pattern 2: www. URLs (only if not already matched by httpRegex)
  // Pattern 3: Domain names without protocol (only if not already matched)
  
  const allMatches: string[] = [];
  const seenNormalized = new Set<string>();
  
  // First, extract http/https URLs (highest priority)
  const httpMatches = text.match(httpRegex) || [];
  httpMatches.forEach(match => {
    const normalized = normalizeUrl(match);
    if (!seenNormalized.has(normalized)) {
      allMatches.push(match);
      seenNormalized.add(normalized);
    }
  });
  
  // Then extract www. URLs (only if not already covered)
  const wwwRegex = /www\.[^\s]+/gi;
  const wwwMatches = text.match(wwwRegex) || [];
  wwwMatches.forEach(match => {
    const normalized = normalizeUrl(match);
    if (!seenNormalized.has(normalized)) {
      allMatches.push(match);
      seenNormalized.add(normalized);
    }
  });
  
  // Finally, extract domain-only URLs (only if not already covered)
  // This is more aggressive, so we'll be more careful
  const domainRegex = /(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s]*)?/gi;
  const domainMatches = text.match(domainRegex) || [];
  domainMatches.forEach(match => {
    // Skip if already covered by http or www patterns
    const normalized = normalizeUrl(match);
    if (!seenNormalized.has(normalized)) {
      // Double-check this isn't part of a longer URL we already matched
      const alreadyMatched = allMatches.some(existing => 
        existing.includes(match) || match.includes(existing)
      );
      if (!alreadyMatched) {
        allMatches.push(match);
        seenNormalized.add(normalized);
      }
    }
  });
  
  // Clean up URLs (remove trailing punctuation that's not part of the URL)
  return allMatches.map(url => {
    // Remove trailing punctuation that's likely not part of the URL
    let cleaned = url.replace(/[.,;:!?)]+(?![^()]*\))$/, '');
    // Remove trailing parentheses if they don't match opening ones
    if ((cleaned.match(/\(/g) || []).length === (cleaned.match(/\)/g) || []).length) {
      cleaned = cleaned.replace(/\)+$/, '');
    }
    return cleaned;
  }).filter(url => url.length > 0);
}

/**
 * Generate a one-sentence summary of what a URL is about
 */
export async function summarizeUrl(url: string, context?: string): Promise<string> {
  try {
    const { text } = await generateText({
      model: openai('gpt-4o'),
      system: 'You are a helpful assistant that creates concise, one-sentence summaries of web links.',
      prompt: context 
        ? `What is this link about? Provide a one-sentence summary.\n\nLink: ${url}\nContext: ${context}`
        : `What is this link about? Provide a one-sentence summary.\n\nLink: ${url}`,
      maxTokens: 100,
    });

    return text.trim().replace(/\.$/, ''); // Remove trailing period if present
  } catch (error) {
    console.error('Error summarizing URL:', error);
    return `Resource: ${url}`;
  }
}

/**
 * Check if URL already exists in resources.txt
 */
async function urlExistsInResources(url: string): Promise<boolean> {
  try {
    const normalized = normalizeUrl(url);
    const content = await fs.readFile(RESOURCES_FILE, 'utf-8').catch(() => '');
    const lines = content.split('\n');
    
    // Check if any line contains this URL (normalized)
    for (const line of lines) {
      if (line.includes(' - ')) {
        const lineUrl = line.split(' - ')[1]?.trim();
        if (lineUrl && normalizeUrl(lineUrl) === normalized) {
          return true;
        }
      }
    }
    return false;
  } catch (error) {
    // If file doesn't exist or can't be read, assume URL doesn't exist
    return false;
  }
}

/**
 * Save URL to resources.txt with summary and timestamp
 */
export async function saveUrlToResources(url: string, summary: string): Promise<void> {
  try {
    // Check if URL already exists to prevent duplicates
    const exists = await urlExistsInResources(url);
    if (exists) {
      console.log(`⏭️  URL already exists in resources.txt, skipping: ${url}`);
      return;
    }
    
    const timestamp = new Date().toISOString();
    const normalizedUrl = prepareUrlForSaving(url);
    const entry = `[${timestamp}] ${summary} - ${normalizedUrl}\n\n`;
    
    // Log the file path for debugging
    console.log(`💾 Saving to file: ${RESOURCES_FILE}`);
    console.log(`   URL: ${normalizedUrl}`);
    console.log(`   Summary: ${summary}`);
    
    // Append to file (creates if doesn't exist)
    await fs.appendFile(RESOURCES_FILE, entry, 'utf-8');
    
    console.log(`✅ Successfully saved resource to resources.txt: ${normalizedUrl}`);
  } catch (error) {
    console.error('❌ Error saving URL to resources:', error);
    console.error(`   File path attempted: ${RESOURCES_FILE}`);
    if (error instanceof Error) {
      console.error(`   Error message: ${error.message}`);
      console.error(`   Error stack: ${error.stack}`);
    }
    throw error; // Re-throw so caller knows it failed
  }
}

/**
 * Process URLs from text: extract, summarize, save, and return text without URLs
 */
export async function processUrls(text: string, context?: string): Promise<string> {
  const urls = extractUrls(text);
  
  console.log(`🔍 URL extraction: Found ${urls.length} URL(s) in text`);
  if (urls.length > 0) {
    console.log(`📎 URLs found:`, urls);
  }
  
  if (urls.length === 0) {
    return text;
  }

  // Process URLs sequentially to avoid rate limiting (instead of in parallel)
  // This prevents hitting OpenAI rate limits when multiple URLs need summarization
  console.log(`🔄 Processing ${urls.length} URL(s) sequentially to avoid rate limits...`);
  
  const results = [];
  for (const url of urls) {
    try {
      console.log(`📝 Summarizing URL: ${url}`);
      const summary = await summarizeUrl(url, context);
      console.log(`✅ Summary for ${url}: ${summary}`);
      await saveUrlToResources(url, summary);
      results.push({ url, summary });
      
      // Small delay between requests to avoid rate limiting
      if (urls.length > 1) {
        await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay between URL summaries
      }
    } catch (error) {
      console.error(`❌ Error processing URL ${url}:`, error);
      
      // Check if it's a rate limit error
      const isRateLimit = error && typeof error === 'object' &&
        ((error as any).statusCode === 429 ||
         (error as any).code === 'rate_limit_exceeded' ||
         String((error as any).message || '').includes('rate limit') ||
         String((error as any).message || '').includes('quota'));
      
      if (isRateLimit) {
        console.warn(`⚠️ Rate limit hit while processing URL ${url}, will skip remaining URLs`);
        // Still save the URL even if summarization fails
        try {
          await saveUrlToResources(url, `Resource: ${url}`);
        } catch (saveError) {
          console.error(`Failed to save URL ${url}:`, saveError);
        }
        results.push({ url, summary: `Resource: ${url}` });
        break; // Stop processing remaining URLs if rate limited
      }
      
      // Still save the URL even if summarization fails
      try {
        await saveUrlToResources(url, `Resource: ${url}`);
      } catch (saveError) {
        console.error(`Failed to save URL ${url}:`, saveError);
      }
      results.push({ url, summary: `Resource: ${url}` });
    }
  }
  console.log(`✅ Finished processing all URLs`);

  // Remove URLs from text
  let cleanedText = text;
  urls.forEach(url => {
    // Remove the URL and any trailing whitespace/punctuation
    cleanedText = cleanedText.replace(new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '').trim();
  });

  // Clean up multiple spaces
  cleanedText = cleanedText.replace(/\s+/g, ' ').trim();

  return cleanedText;
}

