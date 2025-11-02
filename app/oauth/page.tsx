'use client';

import { useState } from 'react';

export default function OAuthPage() {
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const connectGoogleCalendar = async () => {
    setLoading(true);
    setError(null);
    setSession(null);

    try {
      // Use Metorial OAuth flow which handles the server deployment ID automatically
      const response = await fetch('/api/oauth/metorial', {
        method: 'GET',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to create OAuth session');
      }

      const data = await response.json();
      setSession(data.session);

      // Automatically redirect to OAuth URL
      if (data.session.url) {
        window.location.href = data.session.url;
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'An error occurred';
      setError(errorMessage);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <h1 className="text-3xl font-bold text-gray-800 mb-2">
            Google Calendar OAuth
          </h1>
          <p className="text-gray-600 mb-8">
            Connect your Google Calendar account to enable calendar tools in your AI assistant.
          </p>

                {error && (
                  <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
                    <p className="text-red-800 text-sm font-semibold mb-2">
                      Setup Required
                    </p>
                    <p className="text-red-700 text-sm">{error}</p>
                    {error.includes("OAuth connection") && (
                      <div className="mt-3 text-sm text-red-600 space-y-1">
                        <p className="font-semibold">Your current Metorial server deployment doesn't have Google Calendar OAuth configured.</p>
                        <p className="font-semibold mt-2">Options:</p>
                        <ol className="list-decimal list-inside space-y-1 ml-2">
                          <li>Configure Google Calendar OAuth in Metorial dashboard for your server deployment, OR</li>
                          <li>Use a different Metorial deployment that has Google Calendar configured, OR</li>
                          <li>Use direct Google OAuth (requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)</li>
                        </ol>
                      </div>
                    )}
                  </div>
                )}

          {session && !session.url && (
            <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg">
              <p className="text-green-800 text-sm font-semibold mb-2">
                OAuth Session Created
              </p>
              <div className="text-sm text-gray-700 space-y-1">
                <p>
                  <strong>Session ID:</strong> {session.id}
                </p>
                <p>
                  <strong>Status:</strong> {session.status}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <button
              onClick={connectGoogleCalendar}
              disabled={loading}
              className={`
                w-full px-6 py-3 rounded-lg font-semibold text-white
                transition-all duration-200 transform
                ${
                  loading
                    ? 'bg-gray-400 cursor-not-allowed'
                    : 'bg-blue-500 hover:bg-blue-600 hover:scale-105'
                }
                shadow-lg
              `}
            >
              {loading ? 'Connecting...' : 'Connect Google Calendar'}
            </button>
          </div>

          <div className="mt-8 p-4 bg-gray-50 rounded-lg">
            <h3 className="font-semibold text-gray-700 mb-2">
              How it works:
            </h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-gray-600">
              <li>Click "Connect Google Calendar" to start authentication</li>
              <li>You'll be redirected to Google to authorize the app</li>
              <li>After authorization, you'll be redirected back</li>
              <li>Your Google Calendar connection will be active</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
