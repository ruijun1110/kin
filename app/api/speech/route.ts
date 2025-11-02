import { experimental_generateSpeech as generateSpeech } from 'ai';
import { openai } from '@ai-sdk/openai';
import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    // Check for API key first
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { 
          error: 'OPENAI_API_KEY is missing',
          message: 'Please set OPENAI_API_KEY in your .env file or environment variables'
        },
        { status: 500 }
      );
    }

    const { text, voice = 'alloy' }: { text: string; voice?: string } =
      await req.json();

    if (!text || typeof text !== 'string') {
      return NextResponse.json(
        { error: 'Text is required' },
        { status: 400 }
      );
    }

    // OpenAI client automatically reads from OPENAI_API_KEY env var
    const result = await generateSpeech({
      model: openai.speech('tts-1'),
      text,
      voice: voice as 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer',
      outputFormat: 'mp3',
      speed: 1.0,
    });

    // Return audio as base64 for easy client-side consumption
    const base64Audio = result.audio.base64;

    return NextResponse.json({
      audio: base64Audio,
      mimeType: result.audio.mimeType,
      format: result.audio.format,
      warnings: result.warnings,
    });
  } catch (error: unknown) {
    // Check if it's a NoSpeechGeneratedError-like error
    if (
      error &&
      typeof error === 'object' &&
      'name' in error &&
      (error.name === 'NoSpeechGeneratedError' ||
        (error as any).constructor?.name === 'NoSpeechGeneratedError')
    ) {
      const speechError = error as any;
      return NextResponse.json(
        {
          error: 'Failed to generate speech',
          cause: speechError.cause,
          details: speechError.message || 'Speech generation failed',
        },
        { status: 500 }
      );
    }

    console.error('Speech generation error:', error);
    return NextResponse.json(
      { error: 'Internal server error during speech generation' },
      { status: 500 }
    );
  }
}
