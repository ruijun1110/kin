# Kin AI SDK - Voice Agent

An AI voice agent built with Vercel AI SDK that enables real-time voice conversations with transcription, streaming text generation, and text-to-speech synthesis.

## Features

- 🎤 Real-time audio capture from microphone
- 📝 Speech-to-text transcription using OpenAI Whisper
- 🤖 Streaming AI text generation using GPT-4o
- 🔊 Text-to-speech synthesis using OpenAI TTS
- ⚡ Real-time conversation flow with optimized streaming
- 🔧 MCP tool integration via Metorial (optional) - Enable AI to execute external tools during conversations

## Setup

1. Install dependencies:
```bash
npm install
```

2. Configure environment variables:
```bash
cp .env.example .env
# Edit .env and add your OPENAI_API_KEY
```

3. Run the development server:
```bash
npm run dev
```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

- `app/api/` - API routes for transcription, chat, and speech
- `lib/` - Utility functions for audio, transcription, text generation, and speech synthesis
- `hooks/` - React hooks for audio recording, playback, and voice agent orchestration
- `components/` - UI components for the voice agent interface

## Environment Variables

### Required

- `OPENAI_API_KEY` - Your OpenAI API key for Realtime API, transcription, and text-to-speech.

### Optional (MCP Tool Integration)

To enable MCP tools (Calendar, Slack, Exa search, etc.) via Metorial:

- `METORIAL_API_KEY` - Your Metorial API key. Get it from https://metorial.com
- `METORIAL_SERVER_DEPLOYMENT_ID` - Comma-separated list of Metorial server deployment IDs (server-side, used by chat API)
- `NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID` - **Same value as above** but accessible in browser (required for WebRTC voice agent tool calling)

**Important:** The WebRTC voice agent requires `NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID` to load tools. This should be the same value as `METORIAL_SERVER_DEPLOYMENT_ID`. If tools aren't working in voice mode, check that this variable is set!

Example `.env` file:
```bash
OPENAI_API_KEY=sk-your-key-here
METORIAL_API_KEY=your-metorial-key-here
METORIAL_SERVER_DEPLOYMENT_ID=deployment-id-1,deployment-id-2
NEXT_PUBLIC_METORIAL_SERVER_DEPLOYMENT_ID=deployment-id-1,deployment-id-2
```
