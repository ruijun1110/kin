'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function OAuthSuccessContent() {
  const searchParams = useSearchParams();
  const success = searchParams.get('success');
  const status = searchParams.get('status');
  const email = searchParams.get('email');
  const error = searchParams.get('error');
  const message = searchParams.get('message');

  const isSuccess = success === 'true';

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <h1 className="text-3xl font-bold text-gray-800 mb-2">
            Google Calendar OAuth
          </h1>

          {isSuccess ? (
            <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg">
              <div className="flex items-center gap-3 mb-2">
                <div className="text-3xl">✅</div>
                <h2 className="text-xl font-semibold text-green-800">
                  Authentication Successful!
                </h2>
              </div>
              <p className="text-green-700 text-sm mb-4">
                Your Google Calendar account has been connected successfully.
              </p>
              {email && (
                <div className="text-sm text-gray-700 mt-3">
                  <p>
                    <strong>Connected account:</strong> {email}
                  </p>
                </div>
              )}
              {status && (
                <div className="text-sm text-gray-700 mt-2">
                  <p>
                    <strong>Status:</strong> {status}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
              <div className="flex items-center gap-3 mb-2">
                <div className="text-3xl">❌</div>
                <h2 className="text-xl font-semibold text-red-800">
                  Authentication Failed
                </h2>
              </div>
              <p className="text-red-700 text-sm mb-4">
                {message || 'There was an error during authentication.'}
              </p>
              {error && (
                <div className="text-sm text-gray-700 mt-3">
                  <p>
                    <strong>Error:</strong> {error}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="mt-8 flex gap-4">
            <a
              href="/oauth"
              className="px-6 py-2 bg-gray-200 hover:bg-gray-300 rounded-lg text-gray-700 font-medium transition-colors"
            >
              Back to OAuth
            </a>
            {isSuccess && (
              <a
                href="/"
                className="px-6 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg text-white font-medium transition-colors"
              >
                Go to Voice Agent
              </a>
            )}
          </div>

          {isSuccess && (
            <div className="mt-8 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <h3 className="font-semibold text-blue-800 mb-2">
                Next Steps:
              </h3>
              <ul className="list-disc list-inside space-y-1 text-sm text-blue-700">
                <li>Your access token has been stored securely</li>
                <li>You can now use calendar features in the voice agent</li>
                <li>The refresh token will be used to automatically renew access when needed</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OAuthSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
          <div className="max-w-2xl mx-auto">
            <div className="bg-white rounded-2xl shadow-xl p-8">
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
                <p className="text-gray-600">Loading...</p>
              </div>
            </div>
          </div>
        </div>
      }
    >
      <OAuthSuccessContent />
    </Suspense>
  );
}
