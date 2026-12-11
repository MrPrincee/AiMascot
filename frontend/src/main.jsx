
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import BaoAvatar from "./BaoAvatar.jsx";
import { createVoiceSession } from "./voice-session.js";
import "./styles.css";

function App() {
  const session = useRef(null);

  const [voice, setVoice] = useState({
    state: "idle",
    message: "Ready to start",
  });

  const [citations, setCitations] = useState([]);
  const [transcript, setTranscript] = useState("");
  const [active, setActive] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);

  const activeMessages = useRef({
    user: null,
    assistant: null,
  });

  const nextMessageId = useRef(0);
  const chatContainer = useRef(null);

  useEffect(() => {
    function closeForNavigation() {
      session.current?.stop();
    }

    window.addEventListener("pagehide", closeForNavigation);

    return () => {
      window.removeEventListener(
        "pagehide",
        closeForNavigation
      );

      session.current?.stop(false);
    };
  }, []);

  useEffect(() => {
    const container = chatContainer.current;

    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [chatHistory]);

  function appendChatMessage({ role, text, finished }) {
    if (role !== "user" && role !== "assistant") return;

    let id = activeMessages.current[role];

    if (text) {
      if (id === null) {
        id = nextMessageId.current++;

        activeMessages.current[role] = id;

        const message = {
          id,
          role,
          text,
        };

        setChatHistory((previous) => [
          ...previous,
          message,
        ]);
      } else {
        const messageId = id;

        setChatHistory((previous) =>
          previous.map((message) =>
            message.id === messageId
              ? {
                  ...message,
                  text: message.text + text,
                }
              : message
          )
        );
      }
    }

    if (finished) {
      activeMessages.current[role] = null;
    }
  }

  function clearChatHistory() {
    setChatHistory([]);

    activeMessages.current = {
      user: null,
      assistant: null,
    };

    nextMessageId.current = 0;
  }

  function start() {
    if (session.current) return;

    setCitations([]);
    setTranscript("");
    clearChatHistory();
    setActive(true);

    const next = createVoiceSession({
      onStatus: (message, state) =>
        setVoice({ message, state }),

      onCitations: setCitations,

      onTranscript: setTranscript,

      onChatMessage: appendChatMessage,

      onEnd() {
        session.current = null;

        setActive(false);
        setTranscript("");
        setCitations([]);

        clearChatHistory();
      },
    });

    session.current = next;

    void next.start();
  }

  return (
    <main className="app">
      <h1>AiMascot</h1>

      <div className="layout">
        <BaoAvatar
          session={session}
          voiceState={voice.state}
        />

        <section
          className="conversation"
          aria-labelledby="voice-title"
        >
          <h2 id="voice-title">Talk to Bao</h2>

          <p
            id="voice-status"
            role="status"
            data-state={voice.state}
          >
            {voice.message}
          </p>

          <div className="controls">
            <button
              id="start"
              type="button"
              onClick={start}
              disabled={active}
            >
              Start conversation
            </button>

            <button
              type="button"
              onClick={() => session.current?.stop()}
              disabled={!active}
            >
              End conversation
            </button>
          </div>

          {transcript && (
            <section
              id="captions"
              aria-labelledby="captions-title"
            >
              <h3 id="captions-title">Bao’s reply</h3>

              <p dir="auto">{transcript}</p>
            </section>
          )}

          <section
            id="chat"
            aria-labelledby="chat-title"
          >
            <div className="chat-header">
              <h3 id="chat-title">Conversation history</h3>

              {active && (
                <span className="chat-live">
                  <span className="chat-live-dot" />
                  Live
                </span>
              )}
            </div>

            <div
              className="chat-history"
              ref={chatContainer}
            >
              {chatHistory.length === 0 && (
                <p className="chat-placeholder">
                  {active
                    ? "Start speaking to Bao…"
                    : "Start a conversation to see your messages."}
                </p>
              )}

              {chatHistory.map((message) => (
                <div
                  key={message.id}
                  className={`chat-message ${message.role}`}
                >
                  <span className="chat-role">
                    {message.role === "user" ? "You" : "Bao"}
                  </span>

                  <p dir="auto">{message.text}</p>
                </div>
              ))}
            </div>

            <p className="chat-notice">
              Chat history is cleared when the conversation ends.
            </p>
          </section>

          {citations.length > 0 && (
            <section
              id="sources"
              aria-labelledby="sources-title"
            >
              <h3 id="sources-title">Cited passages</h3>

              {citations.map((passage) => (
                <details key={passage.point_id}>
                  <summary>{passage.title}</summary>

                  <p>{passage.text}</p>
                </details>
              ))}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}

createRoot(document.querySelector("#root")).render(<App />);
