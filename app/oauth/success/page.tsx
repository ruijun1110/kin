'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { Suspense, useEffect } from 'react';

function OAuthSuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const success = searchParams.get('success');
  const status = searchParams.get('status');
  const email = searchParams.get('email');
  const error = searchParams.get('error');
  const message = searchParams.get('message');

  const isSuccess = success === 'true';

  // Auto-redirect to OAuth page after 2 seconds if successful
  useEffect(() => {
    if (isSuccess) {
      const timer = setTimeout(() => {
        router.push('/oauth?from=success');
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isSuccess, router]);

  const getBackgroundGradientClass = () => {
    return 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900';
  };

  return (
    <div className={`min-h-screen fixed inset-0 ${getBackgroundGradientClass()} flex items-center justify-center`}>
      <div className="w-full max-w-2xl px-6">
        <div className="bg-[#252525]/50 backdrop-blur-sm rounded-2xl p-12 border-2 border-[#333]">
          {isSuccess ? (
            <div className="text-center">
              {/* Success Icon */}
              <div className="mb-8 flex justify-center">
                <div className="w-24 h-24 rounded-full bg-green-500/20 border-2 border-green-500 flex items-center justify-center">
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#4ade80"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                </div>
              </div>

              {/* Title */}
              <h1 className="text-4xl font-light text-[#E0E0E0] mb-4">
                Authentication Successful!
              </h1>

              {/* Message */}
              <p className="text-[#B0B0B0] text-lg mb-8">
                Your service has been connected successfully.
              </p>

              {/* Details */}
              {(email || status) && (
                <div className="mb-8 p-4 bg-[#1a1a1a]/50 rounded-lg border border-[#333]">
                  {email && (
                    <p className="text-[#B0B0B0] text-sm mb-2">
                      <span className="text-[#888]">Connected account:</span>{' '}
                      <span className="text-[#E0E0E0]">{email}</span>
                    </p>
                  )}
                  {status && (
                    <p className="text-[#B0B0B0] text-sm">
                      <span className="text-[#888]">Status:</span>{' '}
                      <span className="text-[#E0E0E0] capitalize">{status}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Redirecting message */}
              <p className="text-[#888] text-sm mb-6">
                Redirecting back to services...
              </p>

              {/* Manual link */}
              <a
                href="/oauth?from=success"
                className="text-[#7A9CC6] hover:text-[#8ab3d6] text-sm transition-colors"
              >
                Or click here to go back
              </a>
            </div>
          ) : (
            <div className="text-center">
              {/* Error Icon */}
              <div className="mb-8 flex justify-center">
                <div className="w-24 h-24 rounded-full bg-red-500/20 border-2 border-red-500 flex items-center justify-center">
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#f87171"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </div>
              </div>

              {/* Title */}
              <h1 className="text-4xl font-light text-[#E0E0E0] mb-4">
                Authentication Failed
              </h1>

              {/* Message */}
              <p className="text-[#B0B0B0] text-lg mb-8">
                {message || 'An error occurred during authentication.'}
              </p>

              {/* Error details */}
              {error && (
                <div className="mb-8 p-4 bg-red-500/10 rounded-lg border border-red-500/30">
                  <p className="text-red-300 text-sm">
                    <span className="text-red-400">Error:</span> {error}
                  </p>
                </div>
              )}

              {/* Back link */}
              <a
                href="/oauth"
                className="inline-block text-[#7A9CC6] hover:text-[#8ab3d6] text-sm transition-colors"
              >
                ← Back to services
              </a>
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
        <div className="min-h-screen fixed inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center">
          <div className="w-full max-w-2xl px-6">
            <div className="bg-[#252525]/50 backdrop-blur-sm rounded-2xl p-12 border-2 border-[#333] text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#7A9CC6] mx-auto mb-4"></div>
              <p className="text-[#B0B0B0]">Loading...</p>
            </div>
          </div>
        </div>
      }
    >
      <OAuthSuccessContent />
    </Suspense>
  );
}
