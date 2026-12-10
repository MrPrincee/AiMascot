import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import BaoAvatar from "./BaoAvatar.jsx";
import { createVoiceSession } from "./voice-session.js";
import "./styles.css";

function App() {
  const session = useRef(null);
  const [voice, setVoice] = useState({ state: "idle", message: "Ready to start" });
  const [citations, setCitations] = useState([]);
  const [transcript, setTranscript] = useState("");
  const [active, setActive] = useState(false);

  useEffect(() => {
    function closeForNavigation() {
      session.current?.stop();
    }
    window.addEventListener("pagehide", closeForNavigation);
    return () => {
      window.removeEventListener("pagehide", closeForNavigation);
      session.current?.stop(false);
    };
  }, []);

  function start() {
    if (session.current) return;
    setCitations([]);
    setTranscript("");
    setActive(true);
    const next = createVoiceSession({
      onStatus: (message, state) => setVoice({ message, state }),
      onCitations: setCitations,
      onTranscript: setTranscript,
      onEnd() {
        session.current = null;
        setActive(false);
      },
    });
    session.current = next;
    void next.start();
  }

  return (
    <main className="app">
      <h1>AiMascot</h1>
      <div className="layout">
        <BaoAvatar session={session} voiceState={voice.state} />
        <section className="conversation" aria-labelledby="voice-title">
          <h2 id="voice-title">Talk to Bao</h2>
          <p id="voice-status" role="status" data-state={voice.state}>{voice.message}</p>
          <div className="controls">
            <button id="start" type="button" onClick={start} disabled={active}>
              Start conversation
            </button>
            <button type="button" onClick={() => session.current?.stop()} disabled={!active}>
              End conversation
            </button>
          </div>
          {transcript && (
            <section id="captions" aria-labelledby="captions-title">
              <h3 id="captions-title">Bao’s reply</h3>
              <p dir="auto">{transcript}</p>
            </section>
          )}
          {citations.length > 0 && (
            <section id="sources" aria-labelledby="sources-title">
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
