import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import MascotAvatar from "./MascotAvatar.jsx";
import { createVoiceSession } from "./voice-session.js";
import "./styles.css";

const MASCOTS = {
  bao: {
    name: "Bao",
    topics: [
      {
        name: "Account",
        questions: [
          "How do I register and verify my account?",
          "How do I enable two-factor authentication?",
        ],
      },
      {
        name: "Bonuses",
        questions: ["What are the terms of the welcome bonus?"],
      },
    ],
  },
  tiko: {
    name: "Tiko",
    topics: [
      {
        name: "Deposits",
        questions: [
          "What deposit methods are available?",
          "What should I do if my deposit is still pending?",
        ],
      },
      {
        name: "Withdrawals",
        questions: [
          "What withdrawal methods are available?",
          "How long does a withdrawal take?",
        ],
      },
    ],
  },
};

function App() {
  const session = useRef(null);
  const [mascotId, setMascotId] = useState("bao");
  const mascot = MASCOTS[mascotId];
  const nextMascotId = mascotId === "bao" ? "tiko" : "bao";

  const [voice, setVoice] = useState({
    state: "idle",
    message: "Ready to start",
  });

  const [citations, setCitations] = useState([]);
  const [transcript, setTranscript] = useState("");
  const [active, setActive] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);
  const [selectedTopic, setSelectedTopic] = useState(null);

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

  function switchMascot() {
    session.current?.stop();
    setMascotId(nextMascotId);
    setSelectedTopic(null);
    setVoice({ state: "idle", message: "Ready to start" });
  }

  function start() {
    if (session.current) return;

    setCitations([]);
    setTranscript("");
    clearChatHistory();
    setActive(true);

    const next = createVoiceSession({
      mascotId,
      mascotName: mascot.name,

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
        <div className="mascot-panel">
          <MascotAvatar
            key={mascotId}
            mascotId={mascotId}
            name={mascot.name}
            session={session}
            voiceState={voice.state}
          />
          <button className="mascot-switch" type="button" onClick={switchMascot}>
            Switch to {MASCOTS[nextMascotId].name}
          </button>
        </div>

        <section
          className="conversation"
          aria-labelledby="voice-title"
        >
          <h2 id="voice-title">{mascot.name}</h2>

          <p
            id="voice-status"
            role="status"
            data-state={voice.state}
          >
            {voice.message}
          </p>

          <div className="controls">
            <button
              className="start-conversation"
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

          <section id="topics" aria-labelledby="topics-title">
            <h3 id="topics-title">Topics you can ask {mascot.name} about</h3>

            <div className="controls topic-buttons">
              {mascot.topics.map((topic) => (
                <button
                  key={topic.name}
                  type="button"
                  aria-pressed={selectedTopic === topic}
                  onClick={() => setSelectedTopic(topic)}
                >
                  {topic.name}
                </button>
              ))}
            </div>

            <div aria-live="polite">
              {selectedTopic && (
                <>
                  <p className="topic-instructions">
                    {active
                      ? `Ask ${mascot.name} one of these questions aloud.`
                      : "Start a conversation, then ask one of these questions aloud."}
                  </p>

                  <ul className="topic-questions">
                    {selectedTopic.questions.map((question) => (
                      <li key={question}>{question}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>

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
                    ? `Start speaking to ${mascot.name}…`
                    : "Start a conversation to see your messages."}
                </p>
              )}

              {chatHistory.map((message) => (
                <div
                  key={message.id}
                  className={`chat-message ${message.role}`}
                >
                  <span className="chat-role">
                    {message.role === "user" ? "You" : mascot.name}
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
