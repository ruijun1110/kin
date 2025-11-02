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

- `OPENAI_API_KEY` - Required. Your OpenAI API key for transcription, text generation, and TTS.
- `METORIAL_API_KEY` - Optional. Your Metorial API key for MCP tool integration. Get it from https://metorial.com
- `METORIAL_SERVER_DEPLOYMENT_ID` - Optional. Comma-separated list of Metorial server deployment IDs to connect to for tool access.
