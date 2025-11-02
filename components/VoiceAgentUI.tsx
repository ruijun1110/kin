'use client';

import { useVoiceAgent } from '@/hooks/useVoiceAgent';
import { useState, useEffect } from 'react';

export default function VoiceAgentUI() {
  const {
    status,
    messages,
    error,
    startRecording,
    stopRecordingAndProcess,
    stopConversation,
    isActive,
  } = useVoiceAgent();


  const getStatusMessage = () => {
    switch (status) {
      case 'recording':
        return '🎤 Recording...';
      case 'transcribing':
        return '📝 Transcribing...';
      case 'thinking':
        return '🤔 Thinking...';
      case 'speaking':
        return '🔊 Speaking...';
      default:
        return 'Ready to chat';
    }
  };

  const getStatusColor = () => {
    switch (status) {
      case 'recording':
        return 'bg-red-500';
      case 'transcribing':
      case 'thinking':
        return 'bg-yellow-500';
      case 'speaking':
        return 'bg-green-500';
      default:
        return 'bg-gray-500';
    }
  };

  const handleToggleRecording = async () => {
    if (status === 'recording') {
      await stopRecordingAndProcess();
    } else if (status === 'idle') {
      await startRecording();
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <h1 className="text-3xl font-bold text-gray-800 mb-2">
            AI Voice Agent
          </h1>
          <p className="text-gray-600 mb-8">
            Have a natural conversation with AI using your voice
          </p>

          {/* Status Indicator */}
          <div className="mb-6">
            <div className="flex items-center gap-3 mb-2">
              <div
                className={`w-4 h-4 rounded-full ${getStatusColor()} ${
                  status !== 'idle' ? 'animate-pulse' : ''
                }`}
              />
              <span className="text-lg font-medium text-gray-700">
                {getStatusMessage()}
              </span>
            </div>
          </div>

          {/* Error Display */}
          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-red-800 text-sm">{error}</p>
            </div>
          )}

          {/* Control Button */}
          <div className="mb-8 flex justify-center">
            <button
              onClick={handleToggleRecording}
              disabled={status !== 'idle' && status !== 'recording'}
              className={`
                px-8 py-4 rounded-full font-semibold text-lg
                transition-all duration-200 transform
                ${
                  status === 'recording'
                    ? 'bg-red-500 hover:bg-red-600 text-white'
                    : status === 'idle'
                      ? 'bg-blue-500 hover:bg-blue-600 text-white'
                      : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                }
                ${status !== 'idle' && status !== 'recording' ? '' : 'hover:scale-105'}
                shadow-lg
              `}
            >
              {status === 'recording' ? '⏹️ Stop & Send' : '🎤 Start Recording'}
            </button>
          </div>

          {isActive && status !== 'recording' && (
            <button
              onClick={stopConversation}
              className="mb-6 px-4 py-2 bg-gray-200 hover:bg-gray-300 rounded-lg text-sm text-gray-700"
            >
              Cancel
            </button>
          )}

          {/* Conversation Messages */}
          <div className="space-y-4 mb-8">
            <h2 className="text-xl font-semibold text-gray-700 mb-4">
              Conversation
            </h2>
            {messages.length === 0 ? (
              <p className="text-gray-500 text-center py-8">
                No messages yet. Start recording to begin!
              </p>
            ) : (
              <div className="space-y-3">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`p-4 rounded-lg ${
                      message.role === 'user'
                        ? 'bg-blue-50 ml-8'
                        : 'bg-green-50 mr-8'
                    }`}
                  >
                    <div className="font-semibold text-sm text-gray-600 mb-1">
                      {message.role === 'user' ? 'You' : 'AI'}
                    </div>
                    <div className="text-gray-800 whitespace-pre-wrap">
                      {Array.isArray(message.content)
                        ? message.content
                            .filter((part) => part.type === 'text')
                            .map((part, i) => (
                              <span key={i}>{part.text}</span>
                            ))
                        : typeof message.content === 'string'
                          ? message.content
                          : ''}
                    </div>
                  </div>
                ))}
                {status === 'thinking' && (
                  <div className="p-4 rounded-lg bg-green-50 mr-8">
                    <div className="font-semibold text-sm text-gray-600 mb-1">
                      AI
                    </div>
                    <div className="flex items-center gap-2 text-gray-600">
                      <div className="flex gap-1">
                        <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
                        <div
                          className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                          style={{ animationDelay: '0.1s' }}
                        />
                        <div
                          className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                          style={{ animationDelay: '0.2s' }}
                        />
                      </div>
                      <span className="text-sm">Thinking...</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Instructions */}
          <div className="mt-8 p-4 bg-gray-50 rounded-lg">
            <h3 className="font-semibold text-gray-700 mb-2">How to use:</h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-gray-600">
              <li>Click "Start Recording" and speak your message</li>
              <li>Click "Stop & Send" when you're done speaking</li>
              <li>Wait for the AI to transcribe, process, and respond</li>
              <li>The AI will speak its response back to you</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
