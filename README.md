# Kin AI SDK - Voice Agent

An AI voice agent built with Vercel AI SDK that enables real-time voice conversations with transcription, streaming text generation, and text-to-speech synthesis.

## Features

- 🎤 Real-time audio capture from microphone
- 📝 Speech-to-text transcription using OpenAI Whisper
- 🤖 Streaming AI text generation using GPT-4o
- 🔊 Text-to-speech synthesis using OpenAI TTS
- ⚡ Real-time conversation flow with optimized streaming
- 🔧 MCP tool integration via Metorial (optional) - Enable AI to execute external tools during conversations
- 📅 Google Calendar integration (optional) - Connect your Google Calendar for calendar management features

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
- `METORIAL_SERVER_DEPLOYMENT_ID` - Optional. Comma-separated list of Metorial server deployment IDs to connect to for tool access. This is automatically used for OAuth flows.
- `METORIAL_SLACK_CONNECTION_ID` - Optional. Your Metorial Slack connection ID for direct Slack OAuth. This is the preferred method for Slack authentication if you have a dedicated Slack connection configured in Metorial.
- `METORIAL_CALENDAR_CONNECTION_ID` - Optional. Your Metorial Calendar connection ID for direct Calendar OAuth. This is the preferred method for Calendar authentication if you have a dedicated Calendar connection configured in Metorial.

### Setting up Google Calendar OAuth

The app uses Metorial's OAuth flow for Google Calendar integration. To set it up:

1. **Configure Metorial:**
   - Make sure you have `METORIAL_API_KEY` and `METORIAL_SERVER_DEPLOYMENT_ID` configured in your `.env` file
   - Your `METORIAL_SERVER_DEPLOYMENT_ID` should point to a Metorial server deployment that's configured for Google Calendar

2. **Authenticate:**
   - Visit `/oauth` to authenticate with Google Calendar
   - Click "Connect Google Calendar" and you'll be redirected to Google to authorize the app
   - After authorization, your Google Calendar connection will be active

The app automatically handles:
- Creating Metorial OAuth sessions
- Redirecting to the Google OAuth flow
- Storing session credentials securely
- Making the calendar tools available in the chat
