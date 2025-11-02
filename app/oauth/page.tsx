'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';

interface ServiceStatus {
  calendar: boolean;
  slack: boolean;
}

function OAuthPageContent() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState<{ [key: string]: boolean }>({});
  const [error, setError] = useState<string | null>(null);
  const [serviceStatus, setServiceStatus] = useState<ServiceStatus>({
    calendar: false,
    slack: false,
  });
  
  // Check if we're returning from OAuth success
  const fromSuccess = searchParams?.get('from') === 'success';

  const checkAuthStatus = async () => {
    try {
      const response = await fetch('/api/oauth/status', {
        cache: 'no-store', // Don't cache the response
      });
      if (response.ok) {
        const data = await response.json();
        setServiceStatus(data.services || { calendar: false, slack: false });
      }
    } catch (err) {
      console.error('Failed to check auth status:', err);
    }
  };

  // Check authentication status on mount and when page becomes visible
  useEffect(() => {
    // If returning from success, check immediately and more frequently
    if (fromSuccess) {
      checkAuthStatus();
      // Poll more frequently after returning from OAuth
      const pollInterval = setInterval(() => {
        checkAuthStatus();
      }, 1000);
      
      const pollTimeout = setTimeout(() => {
        clearInterval(pollInterval);
      }, 15000); // Poll for 15 seconds after returning
      
      return () => {
        clearInterval(pollInterval);
        clearTimeout(pollTimeout);
      };
    }
    
    checkAuthStatus();
    
    // Check again when page becomes visible (after returning from OAuth)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAuthStatus();
      }
    };
    
    // Check on focus (in case user switches tabs)
    const handleFocus = () => {
      checkAuthStatus();
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    
    // Poll for status updates every 2 seconds (for 10 seconds after mount)
    const pollInterval = setInterval(() => {
      checkAuthStatus();
    }, 2000);
    
    const pollTimeout = setTimeout(() => {
      clearInterval(pollInterval);
    }, 10000);
    
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      clearInterval(pollInterval);
      clearTimeout(pollTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromSuccess]); // Re-run if fromSuccess changes

  const connectService = async (service: 'calendar' | 'slack') => {
    setLoading({ ...loading, [service]: true });
    setError(null);

    try {
      // Always pass the service parameter to ensure we get the right OAuth flow
      // For Slack, we pass force_login=true to clear cookies and force fresh login
      const apiEndpoint = `/api/oauth/metorial?service=${service}${service === 'slack' ? '&force_login=true' : ''}`;

      const response = await fetch(apiEndpoint, {
        method: 'GET',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to create OAuth session');
      }

      const data = await response.json();
      
      // Automatically redirect to OAuth URL
      if (data.session?.url) {
        window.location.href = data.session.url;
      } else {
        throw new Error('No OAuth URL provided');
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'An error occurred';
      setError(errorMessage);
      setLoading({ ...loading, [service]: false });
    }
  };

  const getBackgroundGradientClass = () => {
    // Match the main UI's gradient style
    return 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900';
  };

  return (
    <div className={`min-h-screen fixed inset-0 ${getBackgroundGradientClass()} flex items-center justify-center`}>
      <div className="w-full max-w-4xl px-6">
        {/* Title */}
        <div className="text-center mb-12">
          <h1 className="text-5xl font-light text-[#E0E0E0] mb-4">
            Connect Services
          </h1>
          <p className="text-[#B0B0B0] text-lg">
            Authenticate with your services to enable AI features
          </p>
        </div>

        {/* Error message */}
        {error && (
          <div className="mb-8 p-4 bg-red-500/20 border border-red-500/30 rounded-lg text-center">
            <p className="text-red-300 text-sm">{error}</p>
          </div>
        )}

        {/* Services grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Google Calendar */}
          <div
            className={`
              relative group cursor-pointer
              transition-all duration-300
              ${serviceStatus.calendar 
                ? 'opacity-100' 
                : 'opacity-50 hover:opacity-70'
              }
            `}
            onClick={() => !loading.calendar && connectService('calendar')}
          >
            <div
              className={`
                bg-[#252525]/50 backdrop-blur-sm rounded-2xl p-8
                border-2 transition-all duration-300
                ${serviceStatus.calendar
                  ? 'border-[#7A9CC6] shadow-lg shadow-[#7A9CC6]/20'
                  : 'border-[#333] hover:border-[#444]'
                }
                ${loading.calendar ? 'pointer-events-none' : 'hover:bg-[#252525]/70'}
              `}
            >
              {/* Status indicator */}
              {serviceStatus.calendar && (
                <div className="absolute top-4 right-4">
                  <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></div>
                </div>
              )}

              {/* Icon */}
              <div className="flex items-center justify-center mb-6">
                <svg
                  width="64"
                  height="64"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={serviceStatus.calendar ? "#7A9CC6" : "#666"}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-colors duration-300"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
              </div>

              {/* Title */}
              <h3
                className={`
                  text-2xl font-light mb-3 text-center
                  ${serviceStatus.calendar ? 'text-[#E0E0E0]' : 'text-[#888]'}
                `}
              >
                Google Calendar
              </h3>

              {/* Description */}
              <p
                className={`
                  text-sm text-center
                  ${serviceStatus.calendar ? 'text-[#B0B0B0]' : 'text-[#666]'}
                `}
              >
                {serviceStatus.calendar
                  ? 'Connected ✓'
                  : 'Enable calendar scheduling and event management'}
              </p>

              {/* Loading indicator */}
              {loading.calendar && (
                <div className="mt-6 flex justify-center">
                  <div className="w-6 h-6 border-2 border-[#7A9CC6] border-t-transparent rounded-full animate-spin"></div>
                </div>
              )}
            </div>
          </div>

          {/* Slack */}
          <div
            className={`
              relative group cursor-pointer
              transition-all duration-300
              ${serviceStatus.slack 
                ? 'opacity-100' 
                : 'opacity-50 hover:opacity-70'
              }
            `}
            onClick={() => !loading.slack && connectService('slack')}
          >
            <div
              className={`
                bg-[#252525]/50 backdrop-blur-sm rounded-2xl p-8
                border-2 transition-all duration-300
                ${serviceStatus.slack
                  ? 'border-[#7A9CC6] shadow-lg shadow-[#7A9CC6]/20'
                  : 'border-[#333] hover:border-[#444]'
                }
                ${loading.slack ? 'pointer-events-none' : 'hover:bg-[#252525]/70'}
              `}
            >
              {/* Status indicator */}
              {serviceStatus.slack && (
                <div className="absolute top-4 right-4">
                  <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></div>
                </div>
              )}

              {/* Icon */}
              <div className="flex items-center justify-center mb-6">
                <svg
                  width="64"
                  height="64"
                  viewBox="0 0 24 24"
                  fill={serviceStatus.slack ? "#7A9CC6" : "#666"}
                  className="transition-colors duration-300"
                >
                  <path d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 5.042a2.528 2.528 0 0 1-2.52-2.52A2.528 2.528 0 0 1 18.956 0a2.528 2.528 0 0 1 2.523 2.522v2.52h-2.523zM18.956 6.313a2.528 2.528 0 0 1 2.523 2.521 2.528 2.528 0 0 1-2.523 2.521h-6.313A2.528 2.528 0 0 1 10.12 8.834a2.528 2.528 0 0 1 2.523-2.521h6.313zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.521h2.52zM13.895 18.956a2.527 2.527 0 0 1-2.521-2.522 2.527 2.527 0 0 1 2.521-2.52h6.313A2.528 2.528 0 0 1 24 16.434a2.528 2.528 0 0 1-2.522 2.522h-6.313z"/>
                </svg>
              </div>

              {/* Title */}
              <h3
                className={`
                  text-2xl font-light mb-3 text-center
                  ${serviceStatus.slack ? 'text-[#E0E0E0]' : 'text-[#888]'}
                `}
              >
                Slack
              </h3>

              {/* Description */}
              <p
                className={`
                  text-sm text-center
                  ${serviceStatus.slack ? 'text-[#B0B0B0]' : 'text-[#666]'}
                `}
              >
                {serviceStatus.slack
                  ? 'Connected ✓'
                  : 'Enable Slack notifications for calendar events'}
              </p>

              {/* Loading indicator */}
              {loading.slack && (
                <div className="mt-6 flex justify-center">
                  <div className="w-6 h-6 border-2 border-[#7A9CC6] border-t-transparent rounded-full animate-spin"></div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Back button */}
        <div className="mt-12 text-center">
          <a
            href="/"
            className="text-[#7A9CC6] hover:text-[#8ab3d6] text-sm transition-colors"
          >
            ← Back to main
          </a>
        </div>
      </div>
    </div>
  );
}

export default function OAuthPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen fixed inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center">
          <div className="text-[#B0B0B0]">Loading...</div>
        </div>
      }
    >
      <OAuthPageContent />
    </Suspense>
  );
}
