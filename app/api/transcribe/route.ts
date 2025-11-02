import { experimental_transcribe as transcribe } from "ai";
import { openai } from "@ai-sdk/openai";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    // Check for API key first
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { 
          error: "OPENAI_API_KEY is missing",
          message: "Please set OPENAI_API_KEY in your .env file or environment variables"
        },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;

    if (!audioFile) {
      return NextResponse.json(
        { error: "No audio file provided" },
        { status: 400 }
      );
    }

    // Convert File to ArrayBuffer then to Uint8Array
    const arrayBuffer = await audioFile.arrayBuffer();
    const audioData = new Uint8Array(arrayBuffer);

    // OpenAI client automatically reads from OPENAI_API_KEY env var
    const result = await transcribe({
      model: openai.transcription("whisper-1"),
      audio: audioData,
      // Note: language parameter not supported in AI SDK v4, model auto-detects
    });

    return NextResponse.json({
      text: result.text,
      language: result.language,
      duration: result.durationInSeconds,
      segments: result.segments,
    });
  } catch (error: unknown) {
    console.error("Transcription error:", error);

    // Check if it's a NoTranscriptGeneratedError-like error
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      (error.name === "NoTranscriptGeneratedError" ||
        (error as any).constructor?.name === "NoTranscriptGeneratedError")
    ) {
      const transcriptError = error as any;
      return NextResponse.json(
        {
          error: "Failed to generate transcript",
          cause: transcriptError.cause,
          details: transcriptError.message || "Transcription failed",
        },
        { status: 500 }
      );
    }

    const errorMessage =
      error instanceof Error
        ? error.message
        : "Internal server error during transcription";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
