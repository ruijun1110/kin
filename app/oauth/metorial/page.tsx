'use client';

import { useState } from 'react';

export default function MetorialOAuthPage() {
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverDeploymentId, setServerDeploymentId] = useState('');

  const createOAuthSession = async () => {
    setLoading(true);
    setError(null);
    setSession(null);

    try {
      const response = await fetch('/api/oauth/metorial', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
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
            Metorial OAuth
          </h1>
          <p className="text-gray-600 mb-8">
            Connect your Metorial services to enable additional tools in your AI assistant.
          </p>

          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-red-800 text-sm">{error}</p>
            </div>
          )}

          {session && !session.url && (
            <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg">
              <p className="text-green-800 text-sm font-semibold mb-2">
                Metorial OAuth Session Created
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
            <div>
              <label
                htmlFor="serverDeploymentId"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                Server Deployment ID (Optional)
              </label>
              <input
                type="text"
                id="serverDeploymentId"
                value={serverDeploymentId}
                onChange={(e) => setServerDeploymentId(e.target.value)}
                placeholder="Leave empty to use env variable"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
              <p className="mt-1 text-xs text-gray-500">
                If left empty, will use METORIAL_SERVER_DEPLOYMENT_ID from
                environment variables
              </p>
            </div>

            <button
              onClick={createOAuthSession}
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
              {loading ? 'Creating OAuth Session...' : 'Connect via Metorial'}
            </button>
          </div>

          <div className="mt-8 p-4 bg-gray-50 rounded-lg">
            <h3 className="font-semibold text-gray-700 mb-2">
              How it works:
            </h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-gray-600">
              <li>Click "Connect via Metorial" to create an OAuth session</li>
              <li>You'll be redirected to the provider to authorize the app</li>
              <li>After authorization, you'll be redirected back</li>
              <li>Your Metorial connection will be active</li>
            </ol>
          </div>

          <div className="mt-4 text-center">
            <a
              href="/oauth"
              className="text-sm text-blue-600 hover:underline"
            >
              Or use Google Calendar OAuth directly →
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

