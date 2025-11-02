"use client";

import { useState, useEffect, useRef } from "react";

interface ResourceEntry {
  timestamp: string;
  summary: string;
  url: string;
  formattedDate?: string;
}

interface ResourcesPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ResourcesPanel({ isOpen, onClose }: ResourcesPanelProps) {
  const [resources, setResources] = useState<ResourceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Fetch resources when panel opens
  useEffect(() => {
    if (isOpen) {
      fetchResources();
    }
  }, [isOpen]);

  // Close panel when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isOpen &&
        panelRef.current &&
        !panelRef.current.contains(event.target as Node) &&
        !(event.target as HTMLElement).closest('[data-resources-button]')
      ) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      // Prevent body scroll when panel is open
      document.body.style.overflow = "hidden";
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.body.style.overflow = "";
    };
  }, [isOpen, onClose]);

  const fetchResources = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch("/api/resources");
      if (!response.ok) {
        throw new Error("Failed to fetch resources");
      }
      const data = await response.json();
      setResources(data.resources || []);
    } catch (err) {
      console.error("Error fetching resources:", err);
      setError(err instanceof Error ? err.message : "Failed to load resources");
    } finally {
      setLoading(false);
    }
  };

  const getFaviconUrl = (url: string): string => {
    try {
      const urlObj = new URL(url.startsWith("http") ? url : `https://${url}`);
      return `https://www.google.com/s2/favicons?domain=${urlObj.hostname}&sz=32`;
    } catch {
      return `https://www.google.com/s2/favicons?domain=${url}&sz=32`;
    }
  };

  const getDomainName = (url: string): string => {
    try {
      const urlObj = new URL(url.startsWith("http") ? url : `https://${url}`);
      return urlObj.hostname.replace("www.", "");
    } catch {
      return url;
    }
  };

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 transition-opacity duration-300"
          onClick={onClose}
        />
      )}

      {/* Panel */}
      <div
        ref={panelRef}
        className={`fixed top-0 right-0 h-full w-full max-w-md bg-[#1a1a1a] shadow-2xl z-50 transform transition-transform duration-300 ease-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
        style={{
          boxShadow: "-4px 0 20px rgba(0, 0, 0, 0.3)",
        }}
      >
        {/* Header */}
        <div className="sticky top-0 bg-[#1a1a1a] border-b border-[#333] p-4 flex items-center justify-between z-10">
          <h2 className="text-xl font-semibold text-[#E0E0E0]">Resources</h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-[#2a2a2a] rounded-lg transition-colors text-[#B0B0B0] hover:text-[#E0E0E0]"
            aria-label="Close resources panel"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="h-[calc(100%-73px)] overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <div className="text-[#B0B0B0]">Loading resources...</div>
            </div>
          ) : error ? (
            <div className="p-4 text-center text-[#B0B0B0]">
              <p className="mb-2">{error}</p>
              <button
                onClick={fetchResources}
                className="text-[#7A9CC6] hover:text-[#8ab3d6] underline"
              >
                Try again
              </button>
            </div>
          ) : resources.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center">
              <div className="text-6xl mb-4">📝</div>
              <p className="text-[#B0B0B0] text-lg mb-2">No resources yet</p>
              <p className="text-[#888] text-sm">
                Resources will appear here when you share links in conversations
              </p>
            </div>
          ) : (
            <div className="p-4 space-y-4">
              {resources.map((resource, index) => (
                <div
                  key={`${resource.timestamp}-${index}`}
                  className="bg-[#252525] rounded-lg p-4 hover:bg-[#2a2a2a] transition-colors border border-[#333]"
                >
                  {/* Header with icon and date */}
                  <div className="flex items-start gap-3 mb-3">
                    <img
                      src={getFaviconUrl(resource.url)}
                      alt=""
                      className="w-6 h-6 rounded flex-shrink-0 mt-1"
                      onError={(e) => {
                        // Fallback to a generic icon if favicon fails
                        (e.target as HTMLImageElement).src =
                          "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%237A9CC6'%3E%3Cpath d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z'/%3E%3C/svg%3E";
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <a
                        href={resource.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#7A9CC6] hover:text-[#8ab3d6] text-sm font-medium truncate block mb-1"
                      >
                        {getDomainName(resource.url)}
                      </a>
                      <p className="text-[#888] text-xs">{resource.formattedDate || resource.timestamp}</p>
                    </div>
                  </div>

                  {/* Summary */}
                  <p className="text-[#E0E0E0] text-sm mb-3 leading-relaxed">
                    {resource.summary}
                  </p>

                  {/* URL link */}
                  <a
                    href={resource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#7A9CC6] hover:text-[#8ab3d6] text-xs break-all underline truncate block"
                    title={resource.url}
                  >
                    {resource.url}
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

