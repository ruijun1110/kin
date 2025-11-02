"use client";

import { useRef, useState } from "react";

function Page() {
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [inputText, setInputText] = useState("");

  const startSession = async () => {
    try {
      setError(null);

      // Create a peer connection
      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      // Set up to play remote audio from the model
      const audioElement = document.createElement("audio");
      audioElement.autoplay = true;
      audioElementRef.current = audioElement;

      pc.ontrack = (e) => {
        audioElement.srcObject = e.streams[0];
      };

      // Add local audio track for microphone input in the browser
      const ms = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      pc.addTrack(ms.getTracks()[0]);

      // Set up data channel for sending and receiving events
      const dc = pc.createDataChannel("oai-events");
      dataChannelRef.current = dc;

      // Listen for server events
      dc.addEventListener("open", () => {
        console.log("Data channel opened");
      });

      dc.addEventListener("message", (e) => {
        try {
          const event = JSON.parse(e.data);
          console.log("Received event:", event);

          // Display event type in messages
          if (event.type) {
            setMessages((prev) => [...prev, `Event: ${event.type}`]);
          }
        } catch (err) {
          console.error("Error parsing event:", err);
        }
      });

      dc.addEventListener("error", (e) => {
        console.error("Data channel error:", e);
      });

      // Start the session using the Session Description Protocol (SDP)
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const sdpResponse = await fetch("/api/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });

      if (!sdpResponse.ok) {
        console.log("Failed to establish session", sdpResponse);
        throw new Error("Failed to establish session");
      }

      const answerSdp = await sdpResponse.text();
      console.log("Answer SDP", answerSdp);
      const answer: RTCSessionDescriptionInit = {
        type: "answer",
        sdp: answerSdp,
      };

      await pc.setRemoteDescription(answer);
      setIsConnected(true);
    } catch (err) {
      console.error("Error starting session:", err);
      setError(err instanceof Error ? err.message : "Unknown error occurred");
    }
  };

  const sendMessage = () => {
    if (!dataChannelRef.current || !inputText.trim()) return;

    try {
      const event = {
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_text",
              text: inputText,
            },
          ],
        },
      };

      dataChannelRef.current.send(JSON.stringify(event));
      setMessages((prev) => [...prev, `You: ${inputText}`]);
      setInputText("");
    } catch (err) {
      console.error("Error sending message:", err);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      sendMessage();
    }
  };

  return (
    <div className="p-8 max-w-2xl mx-auto">
      <div className="mb-4">
        {isConnected ? (
          <p className="text-green-600">Connected</p>
        ) : error ? (
          <p className="text-red-600">Error: {error}</p>
        ) : (
          <p className="text-gray-600">Click to start session</p>
        )}
      </div>

      <button
        onClick={startSession}
        disabled={isConnected}
        className="mb-6 px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        Button to start the call
      </button>

      {isConnected && (
        <div className="mt-6">
          <div className="border border-gray-300 rounded-lg p-4 mb-4 h-64 overflow-y-auto bg-gray-50">
            {messages.length === 0 ? (
              <p className="text-gray-500 text-sm">No messages yet...</p>
            ) : (
              <div className="space-y-2">
                {messages.map((msg, idx) => (
                  <div key={idx} className="text-sm">
                    {msg}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type a message..."
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              disabled={!isConnected}
            />
            <button
              onClick={sendMessage}
              disabled={!isConnected || !inputText.trim()}
              className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default Page;
