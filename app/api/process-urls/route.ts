import { NextRequest, NextResponse } from 'next/server';
import { processUrls } from '@/lib/url-extractor';

/**
 * POST /api/process-urls
 * Extract URLs from text, summarize them, save to resources.txt, and return text without URLs
 */
export async function POST(req: NextRequest) {
  try {
    const { text, context } = await req.json();

    if (!text || typeof text !== 'string') {
      return NextResponse.json(
        { error: 'Text is required' },
        { status: 400 }
      );
    }

    // Process URLs: extract, summarize, save, and remove from text
    console.log(`📥 Received request to process URLs from text (length: ${text.length})`);
    const cleanedText = await processUrls(text, context);
    console.log(`✅ URL processing complete. Original: ${text.length} chars, Cleaned: ${cleanedText.length} chars`);

    return NextResponse.json({
      cleanedText,
      originalLength: text.length,
      cleanedLength: cleanedText.length,
    });
  } catch (error) {
    console.error('Error processing URLs:', error);
    return NextResponse.json(
      { error: 'Failed to process URLs' },
      { status: 500 }
    );
  }
}

