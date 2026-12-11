import { useEffect, useId, useRef, useState } from "react";
import baoRig from "./bao-rig.json";
import tikoRig from "./tiko-rig.json";

const RIGS = { bao: baoRig, tiko: tikoRig };
const GAZE = {
  bao: {
    centers: [188, 324],
    eyeY: 244,
    eyeRx: 24,
    eyeRy: 28,
    pupilRx: 15.8,
    pupilRy: 19,
    pupilColor: "#15151c",
    highlightX: 5.8,
    highlightY: -6.7,
    highlightRadius: 5.8,
  },
  tiko: {
    centers: [184, 328],
    eyeY: 232,
    eyeRx: 30,
    eyeRy: 36,
    pupilRx: 19.8,
    pupilRy: 24.5,
    pupilColor: "#3a1c10",
    highlightX: 7.2,
    highlightY: -8.6,
    highlightRadius: 7.2,
  },
};
const MOUTH_SHAPES = ["X", "B", "C", "D"];
const QUIET_RMS = 0.012;
const MEDIUM_RMS = 0.045;
const LOUD_RMS = 0.12;
const BLINK_DURATION_MS = 130;

function mouthForVolume(rms) {
  if (rms < QUIET_RMS) return "X";
  if (rms < MEDIUM_RMS) return "B";
  if (rms < LOUD_RMS) return "C";
  return "D";
}

export default function MascotAvatar({ mascotId, name, session, voiceState }) {
  const rig = RIGS[mascotId];
  const gaze = GAZE[mascotId];
  const sprites = `${import.meta.env.BASE_URL}models/${mascotId}/`;
  const eyeSprites = rig.eyes.filter((shape) => shape !== "open");
  const artwork = useRef(null);
  const eyeMask = `mascot-eye-mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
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
    const y = (event.clientY - top - height * gaze.eyeY / rig.canvas[1]) / (height / 2);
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
      aria-label={`${name} character animation`}
      onPointerMove={trackPointer}
      onPointerLeave={() => setGaze(0, 0)}
    >
      <div className="mascot-artwork" ref={artwork} aria-hidden="true">
        <img src={`${sprites}svg/base.svg`} alt="" draggable="false" />

        <svg
          className="mascot-gaze"
          viewBox={`0 0 ${rig.canvas.join(" ")}`}
          hidden={eyes !== "open"}
        >
          <defs>
            <clipPath id={eyeMask}>
              {gaze.centers.map((x) => (
                <ellipse key={x} cx={x} cy={gaze.eyeY} rx={gaze.eyeRx} ry={gaze.eyeRy} />
              ))}
            </clipPath>
          </defs>

          {gaze.centers.map((x) => (
            <ellipse key={x} cx={x} cy={gaze.eyeY} rx={gaze.eyeRx} ry={gaze.eyeRy} fill="#fff" />
          ))}

          <g clipPath={`url(#${eyeMask})`}>
            <g className="mascot-pupils">
              {gaze.centers.map((x) => (
                <g key={x}>
                  <ellipse
                    cx={x}
                    cy={gaze.eyeY + 3}
                    rx={gaze.pupilRx}
                    ry={gaze.pupilRy}
                    fill={gaze.pupilColor}
                  />
                  <circle
                    cx={x + gaze.highlightX}
                    cy={gaze.eyeY + gaze.highlightY}
                    r={gaze.highlightRadius}
                    fill="#fff"
                  />
                </g>
              ))}
            </g>
          </g>
        </svg>

        {eyeSprites.map((shape) => (
          <img
            key={shape}
            src={`${sprites}svg/eyes_${shape}.svg`}
            alt=""
            draggable="false"
            hidden={shape !== eyes}
          />
        ))}

        {MOUTH_SHAPES.map((shape) => (
          <img
            key={shape}
            src={sprites + rig.mouths[shape].svg}
            alt=""
            draggable="false"
            hidden={shape !== mouth}
          />
        ))}
      </div>
    </section>
  );
}
