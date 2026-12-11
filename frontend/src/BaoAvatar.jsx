import { useEffect, useId, useRef, useState } from "react";
import rig from "./bao-rig.json";

const SPRITES = `${import.meta.env.BASE_URL}models/bao/`;
const MOUTH_SHAPES = ["X", "B", "C", "D"];
const QUIET_RMS = 0.012;
const MEDIUM_RMS = 0.045;
const LOUD_RMS = 0.12;
const BLINK_DURATION_MS = 130;
const EYE_SPRITES = rig.eyes.filter((shape) => shape !== "open");

function mouthForVolume(rms) {
  if (rms < QUIET_RMS) return "X";
  if (rms < MEDIUM_RMS) return "B";
  if (rms < LOUD_RMS) return "C";
  return "D";
}

export default function BaoAvatar({ session, voiceState }) {
  const artwork = useRef(null);
  const eyeMask = `bao-eye-mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [mouth, setMouth] = useState("X");
  const [blinking, setBlinking] = useState(false);
  const [smilingEyes, setSmilingEyes] = useState(false);

  const speaking = voiceState === "speaking";
  const expression = speaking && smilingEyes
    ? "happy"
    : voiceState === "waiting" ? "think" : "open";
  const eyes = blinking ? "closed" : expression;

  function setGaze(x, y) {
    artwork.current.style.setProperty("--gaze-x", `${x}px`);
    artwork.current.style.setProperty("--gaze-y", `${y}px`);
  }

  function trackPointer(event) {
    if (event.pointerType === "touch") return;

    const { left, top, width, height } = artwork.current.getBoundingClientRect();
    if (!width || !height) return;

    const x = (event.clientX - left - width / 2) / (width / 2);
    const y = (event.clientY - top - height * 0.48) / (height / 2);
    setGaze(Math.max(-6, Math.min(6, x * 6)), Math.max(-5, Math.min(5, y * 5)));
  }

  useEffect(() => {
    let timer;

    function scheduleBlink() {
      const delay = 2800 + Math.random() * 2200;

      timer = window.setTimeout(() => {
        setBlinking(true);

        timer = window.setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, BLINK_DURATION_MS);
      }, delay);
    }

    scheduleBlink();
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!speaking) return;

    let timer;

    function showSmile() {
      setSmilingEyes(true);

      timer = window.setTimeout(() => {
        setSmilingEyes(false);
        timer = window.setTimeout(showSmile, 1800);
      }, 450);
    }

    timer = window.setTimeout(showSmile, 650);

    return () => {
      window.clearTimeout(timer);
      setSmilingEyes(false);
    };
  }, [speaking]);

  useEffect(() => {
    let frame;
    let currentMouth = "X";
    let smoothedVolume = 0;

    function updateMouth() {
      const rms = session.current?.playbackVolume() ?? 0;
      const smoothing = rms > smoothedVolume ? 0.55 : 0.30;
      smoothedVolume = rms === 0
        ? 0
        : smoothedVolume + (rms - smoothedVolume) * smoothing;

      const nextMouth = mouthForVolume(smoothedVolume);

      if (nextMouth !== currentMouth) {
        currentMouth = nextMouth;
        setMouth(nextMouth);
      }

      frame = requestAnimationFrame(updateMouth);
    }

    frame = requestAnimationFrame(updateMouth);
    return () => cancelAnimationFrame(frame);
  }, [session]);

  return (
    <section
      className="stage"
      aria-label="Bao character animation"
      onPointerMove={trackPointer}
      onPointerLeave={() => setGaze(0, 0)}
    >
      <div className="bao" ref={artwork} aria-hidden="true">
        <img src={`${SPRITES}svg/base.svg`} alt="" draggable="false" />

        <svg
          className="bao-gaze"
          data-speaking={speaking}
          viewBox="0 0 512 512"
          hidden={eyes !== "open"}
        >
          <defs>
            <clipPath id={eyeMask}>
              <ellipse cx="188" cy="244" rx="24" ry="28" />
              <ellipse cx="324" cy="244" rx="24" ry="28" />
            </clipPath>
          </defs>

          <ellipse cx="188" cy="244" rx="24" ry="28" fill="#fff" />
          <ellipse cx="324" cy="244" rx="24" ry="28" fill="#fff" />

          <g clipPath={`url(#${eyeMask})`}>
            <g className="bao-pupils">
              <ellipse cx="188" cy="247" rx="15.8" ry="19" fill="#15151c" />
              <ellipse cx="324" cy="247" rx="15.8" ry="19" fill="#15151c" />
              <circle cx="193.8" cy="237.3" r="5.8" fill="#fff" />
              <circle cx="329.8" cy="237.3" r="5.8" fill="#fff" />
            </g>
          </g>
        </svg>

        {EYE_SPRITES.map((shape) => (
          <img
            key={shape}
            src={`${SPRITES}svg/eyes_${shape}.svg`}
            alt=""
            draggable="false"
            hidden={shape !== eyes}
          />
        ))}

        {MOUTH_SHAPES.map((shape) => (
          <img
            key={shape}
            src={SPRITES + rig.mouths[shape].svg}
            alt=""
            draggable="false"
            hidden={shape !== mouth}
          />
        ))}
      </div>
    </section>
  );
}