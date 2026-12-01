import {
  concertHz,
  dynamicsNote,
  evaluate,
  getPassage,
  median,
  noteName,
  recordRecall,
} from "./practice.js";
import { Session } from "./audio/session.js";

const $ = (id) => document.getElementById(id);
const focusButtons = [...document.querySelectorAll("[data-focus]")];
const namespace = "choirbench.v1";
function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(namespace + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(namespace + key, JSON.stringify(value));
  } catch {}
}
let score,
  phrase,
  notes,
  duration,
  session = null,
  run = 0,
  frameRequest = 0,
  coachAction;
const prefs = load(".settings", {});
let index = Number.isInteger(prefs.index) ? prefs.index : 0;
let focus = ["pitch", "rhythm", "dynamics"].includes(prefs.focus)
  ? prefs.focus
  : "pitch";
let history = load(".recalls", {});
if (!history || typeof history !== "object" || Array.isArray(history))
  history = {};
$("tempo").value = Number(prefs.bpm) || 88;
$("guide").value = prefs.guide === "off" ? "off" : "on";
$("shape").value = ["steady", "grow", "taper"].includes(prefs.shape)
  ? prefs.shape
  : "steady";
const bpm = () => Number($("tempo").value);
const phraseKey = () =>
  [score.pieceId, score.partId, phrase.startBeat].join("/");
const bars = (p) =>
  "Bars " + (1 + Math.floor(p.startBeat / 4)) + "–" + Math.ceil(p.endBeat / 4);
function localDay() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function progress() {
  const count = history[phraseKey()]?.length || 0;
  $("progress").textContent =
    count === 2
      ? "Recalled on two days"
      : count === 1
        ? "One recall day"
        : "No recall marks yet";
}
function setMessage(title, detail, action = null) {
  $("verdict").textContent = title;
  $("detail").textContent = detail;
  coachAction = action?.fn;
  $("action").hidden = !action;
  if (action) $("action").textContent = action.text;
}
function controls(busy) {
  document.body.classList.toggle("performing", busy);
  for (const el of [$("sing"), $("listen"), $("starting")]) el.hidden = busy;
  $("stop").hidden = !busy;
  for (const el of [
    $("phrase"),
    $("tempo"),
    $("guide"),
    $("shape"),
    ...focusButtons,
  ])
    el.disabled = busy;
  $("prev").disabled = busy || index === 0;
  $("next").disabled = busy || index === score.phrases.length - 1;
}
let chartNotes = [],
  playhead,
  chartWidth,
  lastActive = -1;
const ns = "http://www.w3.org/2000/svg";
function svg(tag, attrs, parent, content) {
  const el = document.createElementNS(ns, tag);
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
  if (content !== undefined) el.textContent = content;
  parent.append(el);
  return el;
}
function draw() {
  const chart = $("chart");
  chart.replaceChildren();
  chart.scrollLeft = 0;
  const min = Math.min(...notes.map((n) => n.midi)),
    max = Math.max(...notes.map((n) => n.midi));
  const width = Math.max(
    chart.clientWidth || 300,
    notes.length * 43,
    (phrase.endBeat - phrase.startBeat) * 35,
  );
  chartWidth = width;
  lastActive = -1;
  const layer = svg(
    "svg",
    {
      viewBox: "0 0 " + width + " 126",
      role: "img",
      "aria-label": notes
        .map((n) => n.lyric + " " + noteName(n.midi))
        .join(", "),
    },
    chart,
  );
  layer.style.minWidth = width + "px";
  const x = (b) =>
    8 +
    ((b - phrase.startBeat) / (phrase.endBeat - phrase.startBeat)) *
      (width - 16);
  const y = (m) => 18 + ((max - m) / Math.max(4, max - min)) * 55;
  for (let m = min; m <= max; m++)
    if ([0, 2, 4, 5, 7, 9, 11].includes(m % 12))
      svg(
        "line",
        { x1: 0, x2: width, y1: y(m) + 4, y2: y(m) + 4, class: "lane" },
        layer,
      );
  for (let b = Math.ceil(phrase.startBeat); b < phrase.endBeat; b++)
    svg(
      "line",
      { x1: x(b), x2: x(b), y1: 4, y2: 120, class: b % 4 ? "beat" : "barline" },
      layer,
    );
  chartNotes = notes.map((n) => {
    const left = x(n.beat),
      top = y(n.midi);
    const w = x(n.beat + n.duration) - left;
    const rect = svg(
      "rect",
      {
        x: left,
        y: top,
        width: Math.max(3, w - 2),
        height: 8,
        rx: 3,
        class: "note",
      },
      layer,
    );
    if (w >= 25)
      svg(
        "text",
        { x: left + 1, y: top - 3, class: "pitch-text" },
        layer,
        noteName(n.midi),
      );
    if (w >= 16)
      svg("text", { x: left + 1, y: 108, class: "syllable" }, layer, n.lyric);
    return rect;
  });
  playhead = svg(
    "line",
    { x1: 0, x2: 0, y1: 2, y2: 120, class: "playhead", visibility: "hidden" },
    layer,
  );
}
function reset() {
  phrase = score.phrases[index];
  notes = getPassage(score, phrase, bpm());
  duration = ((phrase.endBeat - phrase.startBeat) * 60) / bpm();
  $("phrase").value = index;
  $("bars").textContent = bars(phrase);
  $("position").textContent =
    "Phrase " + (index + 1) + " of " + score.phrases.length;
  $("tempo-out").value = bpm() + " BPM";
  for (const b of focusButtons)
    b.setAttribute("aria-pressed", b.dataset.focus === focus);
  $("shape-wrap").hidden = focus !== "dynamics";
  $("lyrics").textContent =
    phrase.text || notes.map((n) => n.lyric).join(" · ");
  draw();
  progress();
  controls(false);
  $("live").hidden = true;
  const target = dynamicsNote(notes);
  const help = {
    pitch:
      "Listen to the phrase once. When you sing, take the starting pitch and wait for four clicks.",
    rhythm:
      "Listen for entrances, repeated syllables, and releases. Sing to the pulse after the four clicks.",
    dynamics:
      "On “" +
      target.lyric +
      "” (" +
      noteName(target.midi) +
      ", bar " +
      (1 + Math.floor(target.beat / 4)) +
      "), " +
      {
        steady: "hold a steady level",
        grow: "grow through the vowel",
        taper: "taper through the vowel",
      }[$("shape").value] +
      ". Keep the mic in one place.",
  };
  setMessage(
    focus === "dynamics" ? "Shape a held note." : "Hear it, then sing it back.",
    help[focus],
  );
  save(".settings", {
    index,
    focus,
    bpm: bpm(),
    shape: $("shape").value,
    guide: $("guide").value,
  });
}
function finish() {
  run++;
  cancelAnimationFrame(frameRequest);
  session?.close();
  session = null;
  $("live").hidden = true;
  $("chart").style.visibility = "";
  $("lyrics").style.visibility = "";
  playhead?.setAttribute("visibility", "hidden");
  chartNotes[lastActive]?.classList.remove("active");
  lastActive = -1;
  controls(false);
}
function mark(time, show) {
  if (!show || time < 0 || time > duration) return;
  const i = notes.findIndex(
    (n) => n.start <= time && time < n.start + n.length,
  );
  if (i !== lastActive) {
    chartNotes[lastActive]?.classList.remove("active");
    chartNotes[i]?.classList.add("active");
    lastActive = i;
  }
  const x = 8 + Math.min(1, time / duration) * (chartWidth - 16);
  playhead.setAttribute("visibility", "visible");
  playhead.setAttribute("x1", x);
  playhead.setAttribute("x2", x);
  const chart = $("chart");
  if (x < chart.scrollLeft || x > chart.scrollLeft + chart.clientWidth - 16)
    chart.scrollLeft = Math.max(0, x - chart.clientWidth * 0.24);
}
function showReview(review) {
  if (Number.isInteger(review.noteIndex)) {
    const node = chartNotes[review.noteIndex];
    node.classList.add("problem");
    $("chart").scrollLeft = Math.max(
      0,
      Number(node.getAttribute("x")) - $("chart").clientWidth * 0.3,
    );
  }
  history = recordRecall(history, phraseKey(), {
    review,
    hidden: $("guide").value === "off",
    bpm: bpm(),
    target: score.sourceTempo,
    day: localDay(),
  });
  save(".recalls", history);
  progress();
  if (matchMedia("(max-width:620px)").matches)
    $("verdict").scrollIntoView({ block: "center" });
  const retry = { text: "Hear phrase again", fn: () => start("listen") };
  let action = retry;
  if (review.kind === "pass") {
    action =
      focus === "pitch"
        ? {
            text: "Practice rhythm",
            fn: () => {
              focus = "rhythm";
              reset();
            },
          }
        : { text: "Sing again", fn: () => start("sing") };
  }
  setMessage(review.title, review.detail, action);
}
async function start(mode) {
  if (session || !score) return;
  const token = ++run;
  let s;
  try {
    s = session = new Session();
    const resumed = s.context.resume();
    controls(true);
    draw();
    $("action").hidden = true;
    const frames = [];
    const room = [];
    let startAt = Infinity,
      roomEnd = -Infinity,
      floor = -64,
      roomMeasured = false;
    const recent = [];
    let shownTime = -1;
    let lastDisplayedNote = null;
    const held = dynamicsNote(notes),
      levels = [];
    s.onLoss = () => {
      if (token === run) {
        finish();
        setMessage(
          "Microphone disconnected.",
          "Reconnect the microphone and start a new take.",
        );
      }
    };
    if (mode === "sing") {
      setMessage(
        "Opening the microphone…",
        "Allow microphone access to begin. You can still hear every phrase without it.",
      );
      await Promise.all([
        resumed,
        s.microphone((f) => {
          if (f.time <= roomEnd) room.push(f.db);
          const t = f.time - startAt;
          if (t < -0.35 || t > duration + 0.34) return;
          frames.push({ ...f, time: t });
          if ($("guide").value === "off" || t < 0 || t > duration) return;
          if (
            focus === "dynamics" &&
            s.dynamicsOK &&
            t >= held.start + 0.04 &&
            t < held.start + held.length &&
            f.hz &&
            f.db >= floor
          ) {
            levels.push(f.db);
            if (levels.length >= 6 && t - shownTime >= 0.055) {
              shownTime = t;
              $("live").hidden = false;
              document.querySelector(".tuner").hidden = true;
              const delta =
                median(levels.slice(-5)) - median(levels.slice(0, 5));
              $("readout").textContent =
                noteName(held.midi) +
                " · " +
                (delta >= 0 ? "+" : "") +
                delta.toFixed(1) +
                " dB from your vowel onset";
            }
          }
          if (focus !== "pitch") return;
          const n = notes.find((n) => n.start <= t && t < n.start + n.length);
          if (f.hz && f.db >= floor && n) {
            const cents = 1200 * Math.log2(f.hz / concertHz(n.midi));
            recent.push({ t, cents, id: n.beat });
          }
          const firstVoicedFrame =
            n && f.hz && f.db >= floor && n.beat !== lastDisplayedNote;
          if (t - shownTime < 0.05 && !firstVoicedFrame) return;
          shownTime = t;
          while (recent.length && recent[0].t < t - 0.09) recent.shift();
          const center = median(
            recent.filter((r) => r.id === n?.beat).map((r) => r.cents),
          );
          $("live").hidden = false;
          lastDisplayedNote = Number.isFinite(center) ? n.beat : null;
          $("readout").textContent = Number.isFinite(center)
            ? noteName(n.midi) +
              " · " +
              (Math.abs(center) <= 35
                ? "centered"
                : Math.round(Math.abs(center)) +
                  " cents " +
                  (center < 0 ? "low" : "high"))
            : n
              ? "Listening for " + noteName(n.midi)
              : "Rest";
          document.querySelector(".tuner").hidden = false;
          const needle = document.querySelector(".needle");
          needle.hidden = !Number.isFinite(center);
          needle.style.left = Math.max(0, Math.min(100, 50 + center / 2)) + "%";
        }),
      ]);
    } else await resumed;
    if (token !== run) return;
    const now = s.context.currentTime,
      beat = 60 / bpm(),
      listening = mode === "listen";
    if (mode === "sing") {
      roomEnd = now + 0.56;
      s.tone(concertHz(notes[0].midi), roomEnd + 0.15, 0.46);
      const countAt = roomEnd + 0.84;
      s.count(countAt, beat);
      startAt = countAt + 4 * beat;
    } else {
      startAt = now + 0.08;
      if (listening) s.reference(notes, startAt);
      else s.tone(concertHz(notes[0].midi), startAt, 0.85);
    }
    const hidden = mode === "sing" && $("guide").value === "off";
    const end =
      mode === "starting" ? 0.95 : duration + (mode === "sing" ? 0.4 : 0.05);
    let lastMessage = "";
    function tick() {
      if (token !== run) return;
      const t = s.context.currentTime - startAt;
      let title, detail;
      if (mode === "sing" && s.context.currentTime < roomEnd) {
        title = "Checking the room…";
        detail = "Stay quiet for a moment.";
      } else if (mode === "sing" && t < -4 * beat) {
        title = "Take your starting pitch.";
        detail = noteName(notes[0].midi) + " · the count-in follows.";
      } else if (mode === "sing" && t < 0) {
        title = "Count in · " + Math.min(4, 5 + Math.floor(t / beat));
        detail = "Breathe and hear the opening internally.";
      } else if (mode === "sing") {
        title = hidden ? "Sing from memory." : "Your turn.";
        detail = hidden
          ? "The guide returns after the phrase."
          : "Keep the pulse you heard in the count-in.";
      } else {
        title = listening
          ? "Listen to the tenor line."
          : "Starting pitch · " + noteName(notes[0].midi);
        detail = listening
          ? "Follow the syllables and listen for the spaces between them."
          : "Hear it first, then match it comfortably.";
      }
      if (title !== lastMessage) {
        setMessage(title, detail);
        lastMessage = title;
      }
      if (t >= -0.35 && room.length && !roomMeasured) {
        floor = Math.max(-64, median(room) + 9);
        roomMeasured = true;
      }
      if (hidden && t >= -0.01) {
        $("chart").style.visibility = "hidden";
        $("lyrics").style.visibility = "hidden";
      }
      if (mode !== "starting") mark(t, !hidden);
      if (t >= end) {
        finish();
        if (mode === "sing") {
          const noiseDb = room.length ? median(room) : -65;
          showReview(
            evaluate({
              notes,
              frames,
              bpm: bpm(),
              focus,
              shape: $("shape").value,
              dynamicsOK: s.dynamicsOK,
              noiseDb,
              duration,
            }),
          );
        } else
          setMessage(
            "Ready when you are.",
            "Sing the phrase after the four-count.",
            { text: "Sing phrase", fn: () => start("sing") },
          );
        return;
      }
      frameRequest = requestAnimationFrame(tick);
    }
    tick();
  } catch (error) {
    if (token !== run) return;
    finish();
    const denied = ["NotAllowedError", "SecurityError"].includes(error.name);
    setMessage(
      denied ? "Microphone access is off." : "Audio could not start.",
      denied
        ? "Allow the microphone in your browser to sing, or listen to the tenor line."
        : error.message || "Check your input device and try again.",
      { text: "Hear phrase", fn: () => start("listen") },
    );
  }
}
$("action").onclick = () => coachAction?.();
for (const id of ["sing", "listen", "starting"])
  $(id).onclick = () => start(id);
$("stop").onclick = () => {
  finish();
  setMessage("Take stopped.", "Start again whenever you’re ready.");
};
$("phrase").onchange = () => {
  index = Number($("phrase").value);
  reset();
};
$("prev").onclick = () => {
  index--;
  reset();
};
$("next").onclick = () => {
  index++;
  reset();
};
for (const b of focusButtons)
  b.onclick = () => {
    focus = b.dataset.focus;
    reset();
  };
for (const id of ["tempo", "guide", "shape"]) $(id).oninput = reset;
document.addEventListener("visibilitychange", () => {
  if (document.hidden && session) {
    finish();
    setMessage("Rehearsal paused.", "Return to the phrase when you’re ready.");
  }
});
window.addEventListener("pagehide", () => session?.close());
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (score && !session) draw();
  }, 100);
});
try {
  const r = await fetch("./score/hallelujah-tenor.json");
  if (!r.ok) throw new Error("Score unavailable");
  score = await r.json();
  $("phrase").replaceChildren(
    ...score.phrases.map((p, i) => new Option(p.title, i)),
  );
  index = Math.max(0, Math.min(index, score.phrases.length - 1));
  reset();
  for (const id of ["sing", "listen", "starting"]) $(id).disabled = false;
} catch {
  setMessage(
    "The tenor score could not load.",
    "Check your connection and reload the page.",
  );
}
