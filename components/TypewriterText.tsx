"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { type Message } from "@ai-sdk/react";
import ReactMarkdown from "react-markdown";

interface TypewriterTextProps {
  messages: Message[];
  currentAssistantMessage: string | null;
  isSpeaking: boolean;
  typingSpeed?: number;
}

const HIGHLIGHT_FADE_DELAY = 600;

const tokenizeText = (text: string): string[] => {
  const tokens: string[] = [];
  let index = 0;

  while (index < text.length) {
    if (/\s/.test(text[index] ?? "")) {
      const start = index;
      while (index < text.length && /\s/.test(text[index] ?? "")) {
        index += 1;
      }
      tokens.push(text.slice(start, index));
    } else {
      const start = index;
      while (index < text.length && !/\s/.test(text[index] ?? "")) {
        index += 1;
      }
      while (index < text.length && /\s/.test(text[index] ?? "")) {
        index += 1;
      }
      tokens.push(text.slice(start, index));
    }
  }

  return tokens;
};

export default function TypewriterText({
  messages,
  currentAssistantMessage,
  isSpeaking,
  typingSpeed = 150,
}: TypewriterTextProps) {
  const [currentTokenIndex, setCurrentTokenIndex] = useState(0);
  const [highlightedTokenCount, setHighlightedTokenCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getLastAssistantMessage = (): string => {
    if (currentAssistantMessage) {
      return currentAssistantMessage;
    }

    const assistantMessages = messages.filter(
      (msg) => msg.role === "assistant"
    );

    if (assistantMessages.length === 0) {
      return "";
    }

    const lastMessage = assistantMessages[assistantMessages.length - 1];

    if (Array.isArray(lastMessage.content)) {
      return lastMessage.content
        .filter((part) => part.type === "text")
        .map((part) => part.text || "")
        .join(" ");
    } else if (typeof lastMessage.content === "string") {
      return lastMessage.content;
    }

    return "";
  };

  const fullText = getLastAssistantMessage();
  const tokens = useMemo(() => tokenizeText(fullText), [fullText]);
  const displayedTokens = useMemo(
    () => tokens.slice(0, currentTokenIndex),
    [tokens, currentTokenIndex]
  );
  const displayedText = useMemo(
    () => displayedTokens.join(""),
    [displayedTokens]
  );

  useEffect(() => {
    if (!fullText) {
      setCurrentTokenIndex(0);
      setHighlightedTokenCount(0);
      return;
    }

    if (isSpeaking) {
      setCurrentTokenIndex(0);
      setHighlightedTokenCount(0);
    } else {
      setCurrentTokenIndex(tokens.length);
    }
  }, [fullText, isSpeaking, tokens.length]);

  useEffect(() => {
    if (!isSpeaking || tokens.length === 0) {
      return;
    }

    if (currentTokenIndex >= tokens.length) {
      return;
    }

    const timeout = setTimeout(() => {
      setCurrentTokenIndex((prev) => Math.min(prev + 1, tokens.length));
    }, typingSpeed);

    return () => clearTimeout(timeout);
  }, [isSpeaking, currentTokenIndex, tokens.length, typingSpeed]);

  useEffect(() => {
    if (!isSpeaking) {
      return;
    }

    if (highlightTimeoutRef.current) {
      clearTimeout(highlightTimeoutRef.current);
      highlightTimeoutRef.current = null;
    }

    if (currentTokenIndex === 0) {
      setHighlightedTokenCount(0);
      return;
    }

    setHighlightedTokenCount(1);

    highlightTimeoutRef.current = setTimeout(() => {
      setHighlightedTokenCount(0);
      highlightTimeoutRef.current = null;
    }, HIGHLIGHT_FADE_DELAY);

    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
        highlightTimeoutRef.current = null;
      }
    };
  }, [currentTokenIndex, isSpeaking]);

  useEffect(() => {
    if (isSpeaking || highlightedTokenCount === 0) {
      return;
    }

    if (highlightTimeoutRef.current) {
      clearTimeout(highlightTimeoutRef.current);
    }

    highlightTimeoutRef.current = setTimeout(() => {
      setHighlightedTokenCount(0);
      highlightTimeoutRef.current = null;
    }, HIGHLIGHT_FADE_DELAY);

    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
        highlightTimeoutRef.current = null;
      }
    };
  }, [highlightedTokenCount, isSpeaking]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (containerRef.current && textRef.current) {
      const container = containerRef.current;
      const text = textRef.current;
      if (text.scrollHeight > container.clientHeight) {
        container.scrollTop = container.scrollHeight;
      }
    }
  }, [displayedText, isSpeaking]);

  if (!fullText) {
    return null;
  }

  if (!isSpeaking && !displayedText) {
    return null;
  }

  const highlightedTokenIndices = useMemo(() => {
    if (highlightedTokenCount === 0) {
      return new Set<number>();
    }

    const indices: number[] = [];
    let count = 0;

    for (let i = displayedTokens.length - 1; i >= 0 && count < highlightedTokenCount; i--) {
      if (displayedTokens[i].trim().length === 0) {
        continue;
      }
      indices.unshift(i);
      count++;
    }

    return new Set(indices);
  }, [displayedTokens, highlightedTokenCount]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 overflow-y-auto scroll-smooth"
      style={{
        paddingTop:
          "calc(env(safe-area-inset-top, 0px) + clamp(48px, 12vh, 96px))",
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 25vh)",
        paddingLeft: "5vw",
        paddingRight: "5vw",
        zIndex: 1,
        WebkitOverflowScrolling: "touch",
      }}
      role="region"
      aria-live="polite"
      aria-label="Agent response"
    >
      <div
        ref={textRef}
        style={{
          fontSize: "clamp(2.25rem, 5vw, 2.625rem)",
          lineHeight: 1.6,
          fontWeight: 400,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, Helvetica, sans-serif',
          color: "#E0E0E0",
          textAlign: "left",
          whiteSpace: "pre-wrap",
          overflowWrap: "break-word",
          wordBreak: "normal",
          width: "100%",
          maxWidth: "100%",
        }}
      >
        <ReactMarkdown
          components={{
            // Style all text elements with base colors
            p: ({ node, ...props }) => (
              <p
                style={{
                  color: "#B0B0B0",
                  margin: "0.5em 0",
                  lineHeight: 1.6,
                }}
                {...props}
              />
            ),
            // Bold text
            strong: ({ node, ...props }) => (
              <strong
                style={{
                  color: "#E0E0E0",
                  fontWeight: 600,
                }}
                {...props}
              />
            ),
            // Italic text
            em: ({ node, ...props }) => (
              <em
                style={{
                  color: "#B0B0B0",
                  fontStyle: "italic",
                }}
                {...props}
              />
            ),
            // Code blocks
            code: ({ node, className, ...props }: any) => {
              const isInline = !className;
              return isInline ? (
                <code
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    padding: "0.2em 0.4em",
                    borderRadius: "0.25em",
                    color: "#E0E0E0",
                    fontSize: "0.9em",
                    fontFamily:
                      'Monaco, "Courier New", monospace',
                  }}
                  {...props}
                />
              ) : (
                <code
                  className={className}
                  style={{
                    display: "block",
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    padding: "1em",
                    borderRadius: "0.5em",
                    color: "#E0E0E0",
                    overflow: "auto",
                    fontFamily:
                      'Monaco, "Courier New", monospace',
                  }}
                  {...props}
                />
              );
            },
            // Lists
            ul: ({ node, ...props }) => (
              <ul
                style={{
                  color: "#B0B0B0",
                  margin: "0.5em 0",
                  paddingLeft: "1.5em",
                }}
                {...props}
              />
            ),
            ol: ({ node, ...props }) => (
              <ol
                style={{
                  color: "#B0B0B0",
                  margin: "0.5em 0",
                  paddingLeft: "1.5em",
                }}
                {...props}
              />
            ),
            li: ({ node, ...props }) => (
              <li
                style={{
                  margin: "0.25em 0",
                  color: "#B0B0B0",
                }}
                {...props}
              />
            ),
            // Headings
            h1: ({ node, ...props }) => (
              <h1
                style={{
                  color: "#E0E0E0",
                  fontSize: "1.5em",
                  fontWeight: 600,
                  margin: "0.75em 0 0.5em 0",
                }}
                {...props}
              />
            ),
            h2: ({ node, ...props }) => (
              <h2
                style={{
                  color: "#E0E0E0",
                  fontSize: "1.3em",
                  fontWeight: 600,
                  margin: "0.75em 0 0.5em 0",
                }}
                {...props}
              />
            ),
            h3: ({ node, ...props }) => (
              <h3
                style={{
                  color: "#E0E0E0",
                  fontSize: "1.1em",
                  fontWeight: 600,
                  margin: "0.75em 0 0.5em 0",
                }}
                {...props}
              />
            ),
            // Links
            a: ({ node, ...props }: any) => (
              <a
                style={{
                  color: "#7A9CC6",
                  textDecoration: "underline",
                }}
                {...props}
              />
            ),
            // Blockquotes
            blockquote: ({ node, ...props }) => (
              <blockquote
                style={{
                  borderLeft: "3px solid #7A9CC6",
                  paddingLeft: "1em",
                  margin: "0.5em 0",
                  color: "#B0B0B0",
                  fontStyle: "italic",
                }}
                {...props}
              />
            ),
            // Horizontal rule
            hr: ({ node, ...props }) => (
              <hr
                style={{
                  border: "none",
                  borderTop: "1px solid rgba(255, 255, 255, 0.2)",
                  margin: "1em 0",
                }}
                {...props}
              />
            ),
          }}
        >
          {displayedText}
        </ReactMarkdown>
        {isSpeaking && currentTokenIndex < tokens.length && (
          <span
            className="inline-block animate-pulse"
            style={{
              width: "0.125rem",
              height: "1.2em",
              backgroundColor: "#FFFFFF",
              marginLeft: "0.25rem",
              verticalAlign: "baseline",
            }}
          />
        )}
      </div>
    </div>
  );
}
