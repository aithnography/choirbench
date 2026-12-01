import { noteName } from "./practice.js";
import { parts } from "./parts.js";

const scores = new Map();
function loadStaff(file) {
  if (!scores.has(file)) {
    const promise = fetch(new URL("./score/" + file + ".svg", import.meta.url))
      .then(async (response) => {
        if (!response.ok) throw new Error("Engraving unavailable");
        const root = new DOMParser().parseFromString(
          await response.text(),
          "image/svg+xml",
        ).documentElement;
        if (
          root.localName !== "svg" ||
          !root.querySelector("[data-beat] .notehead")
        )
          throw new Error("Incomplete engraving");
        return root;
      })
      .catch((error) => {
        scores.delete(file);
        throw error;
      });
    scores.set(file, promise);
  }
  return scores.get(file);
}

const lengths = new Map([
  [0.25, "sixteenth note"],
  [0.5, "eighth note"],
  [0.75, "dotted eighth note"],
  [1, "quarter note"],
  [1.5, "dotted quarter note"],
  [2, "half note"],
  [3, "dotted half note"],
  [4, "whole note"],
]);
function prettyBeats(value) {
  const frac = ["", "¼", "½", "¾"][Math.round((value % 1) * 4)] || "";
  return (Math.floor(value) || !frac ? String(Math.floor(value)) : "") + frac;
}
function location(beat, beatsPerBar = 4) {
  return (
    "bar " +
    (Math.floor(beat / beatsPerBar) + 1) +
    ", beat " +
    prettyBeats((beat % beatsPerBar) + 1)
  );
}
export function describeNote(
  note,
  beatsPerBar = 4,
  written = note.beat,
  length = note.duration,
  part = "tenor",
) {
  const name = noteName(note.midi),
    letter = name[0];
  const writtenOctave = Math.floor(note.midi / 12) - (part === "tenor" ? 0 : 1);
  // Diatonic steps above the bottom line, E4 in treble or G2 in bass.
  const steps = 7 * writtenOctave + "CDEFGAB".indexOf(letter) - (part === "bass" ? 18 : 30);
  const positions = [
    "just below the bottom line",
    "on the bottom line",
    "in the first space",
    "on the second line",
    "in the second space",
    "on the middle line",
    "in the third space",
    "on the fourth line",
    "in the fourth space",
    "on the top line",
    "just above the top line",
    "on the first ledger line above",
  ];
  const place = positions[steps + 1];
  const shape =
    (lengths.get(length) || "held note") +
    " (" +
    prettyBeats(length) +
    (length === 1 ? " beat" : " beats") +
    ")";
  const timing =
    length !== note.duration
      ? shape +
        " · tied for " +
        prettyBeats(note.duration) +
        " beats in all (hear the whole tie)"
      : shape;
  const sung =
    written !== note.beat
      ? "Keep holding"
      : note.lyric === "—"
        ? "Continue the vowel"
        : "“" + note.lyric + "”";
  return (
    sung +
    " · " +
    name.slice(0, -1) +
    (place ? " " + place : "") +
    " (sounds " +
    name +
    ") · " +
    timing +
    (note.fermata ? " · fermata" : "") +
    " · " +
    location(written, beatsPerBar)
  );
}
const symbols = {
  clef: "Clef",
  keySig:
    "D major · The two sharps make every F and C sharp unless a printed accidental changes it.",
  meterSig: "4/4 time · Count four quarter-note beats in each complete bar.",
  slur: "Slur · Carry the same syllable across the changing pitches in one connected breath.",
  tie: "Tie · Hold the same pitch through both noteheads without starting the syllable again.",
  dynam: "Written dynamic",
  fermata:
    "Fermata · Sustain the final vowel and watch the conductor for the release.",
};
const selectable =
  "[data-beat],g.rest,g.mRest," +
  Object.keys(symbols)
    .map((name) => "g." + name)
    .join(",");
function symbolText(group, part) {
  if (group.classList.contains("clef")) return parts[part].clef;
  if (group.classList.contains("dynam")) {
    const mark = group.dataset.dynamic;
    const meaning = {
      p: "piano · sing softly",
      f: "forte · sing with a full sound",
      ff: "fortissimo · give a stronger full sound",
    }[mark];
    const bar = Math.floor(Number(group.dataset.sourceBeat) / 4) + 1;
    return (
      mark +
      " · " +
      meaning +
      ". " +
      (group.dataset.courtesy === "true"
        ? "This marking continues from bar " + bar + " in the Novello score."
        : "Marked in the Novello " + part + " part at bar " + bar + ".")
    );
  }
  if (group.classList.contains("rest") || group.classList.contains("mRest")) {
    const length = Number(group.dataset.writtenDuration);
    const name = (lengths.get(length) || "note").replace("note", "rest");
    return (
      name[0].toUpperCase() +
      name.slice(1) +
      " · Count " +
      prettyBeats(length) +
      (length === 1 ? " beat" : " beats") +
      " of silence · " +
      location(Number(group.dataset.writtenBeat)) +
      "."
    );
  }
  return symbols[Object.keys(symbols).find((k) => group.classList.contains(k))];
}

export class Staff {
  constructor(viewport, onPick, onExplain, part = "tenor") {
    this.part = part;
    this.viewport = viewport;
    this.onPick = onPick;
    this.onExplain = onExplain;
    this.segments = [];
    this.sequence = 0;
    this.locked = false;
    viewport.addEventListener("click", (event) => {
      const group = event.target.closest(selectable);
      if (group && !this.locked) this.pick(group);
    });
    viewport.addEventListener("keydown", (event) => {
      const group = event.target.closest(selectable);
      if (!group || this.locked) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        this.pick(group);
        return;
      }
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      const items = [...this.viewport.querySelectorAll(selectable)].filter(
        (el) => !el.classList.contains("outside"),
      );
      const next = items[items.indexOf(group) + direction];
      if (next) {
        this.tabStop(next);
        next.focus();
      }
    });
  }
  tabStop(el) {
    this.viewport
      .querySelector('[tabindex="0"]')
      ?.setAttribute("tabindex", "-1");
    el.setAttribute("tabindex", "0");
  }
  pick(group) {
    if (!group.hasAttribute("data-beat")) {
      this.tabStop(group);
      this.clear("selected");
      this.onExplain(symbolText(group, this.part));
      return;
    }
    const note = this.notes.find((n) => n.beat === Number(group.dataset.beat));
    if (!note) return;
    this.tabStop(group);
    this.clear("selected");
    this.paint(note.beat, "selected");
    this.onPick(
      note,
      describeNote(
        note,
        4,
        Number(group.dataset.writtenBeat),
        Number(group.dataset.writtenDuration),
        this.part,
      ),
      Number(group.dataset.writtenBeat),
    );
  }
  async show(files, notes) {
    const key = files.join(" ");
    const seq = ++this.sequence;
    this.notes = notes;
    if (key !== this.key) {
      this.segments = [];
      this.heads = new Map();
      this.rests = [];
      this.viewport.replaceChildren();
      this.key = null;
      const templates = await Promise.all(files.map(loadStaff));
      if (seq !== this.sequence) return;
      this.viewport.classList.toggle("multiple-systems", files.length > 1);
      for (const template of templates) {
        const svg = document.importNode(template, true);
        const width = svg.viewBox.baseVal.width;
        svg.style.width =
          "clamp(" +
          Math.round(width * 0.85) +
          "px, 100%, " +
          Math.round(width * 1.55) +
          "px)";
        svg.setAttribute("role", "group");
        this.viewport.append(svg);
      }
      for (const g of this.viewport.querySelectorAll(selectable)) {
        g.setAttribute("tabindex", "-1");
        g.setAttribute("role", "button");
        if (!g.hasAttribute("data-beat"))
          g.setAttribute("aria-label", symbolText(g, this.part));
      }
      this.needsHitAreas = true;
      this.segments = [...this.viewport.querySelectorAll("[data-beat]")].map(
        (element) => ({
          element,
          attack: Number(element.dataset.beat),
          written: Number(element.dataset.writtenBeat ?? element.dataset.beat),
        }),
      );
      this.heads = new Map();
      for (const s of this.segments) {
        if (!this.heads.has(s.attack)) this.heads.set(s.attack, []);
        this.heads.get(s.attack).push(s);
      }
      this.rests = [
        ...this.viewport.querySelectorAll(
          "g.rest[data-written-beat],g.mRest[data-written-beat]",
        ),
      ].map((element) => ({
        element,
        beat: Number(element.dataset.writtenBeat),
        duration: Number(element.dataset.writtenDuration),
      }));
      this.key = key;
    }
    const selected = new Map(notes.map((n) => [n.beat, n]));
    for (const s of this.segments) {
      const n = selected.get(s.attack);
      s.inRange = Boolean(n);
      s.element.classList.remove("sounding", "trouble", "selected");
      s.element.classList.toggle("outside", !n);
      s.element.setAttribute("tabindex", "-1");
      if (n) {
        s.element.setAttribute("role", "button");
        s.element.setAttribute(
          "aria-label",
          describeNote(
            n,
            4,
            s.written,
            Number(s.element.dataset.writtenDuration),
            this.part,
          ),
        );
      } else {
        s.element.removeAttribute("role");
        s.element.removeAttribute("aria-label");
      }
    }
    this.prepareHitAreas();
    this.viewport
      .querySelectorAll('[tabindex="0"]')
      .forEach((el) => el.setAttribute("tabindex", "-1"));
    const first = this.segments.find((s) => s.inRange);
    first?.element.setAttribute("tabindex", "0");
    this.viewport.scrollLeft = 0;
    this.viewport.scrollTop = 0;
    if (first && files.length === 1) this.reveal(first.element);
    this.active = null;
  }
  prepareHitAreas() {
    if (!this.needsHitAreas || !this.viewport.getClientRects().length) return;
    for (const g of this.viewport.querySelectorAll(selectable)) {
      const head = g.querySelector(".notehead");
      const box = g.getBBox(),
        h = head?.getBBox();
      const area = document.createElementNS(g.namespaceURI, "rect");
      // Include stem and underlay in the note's tappable column. Symbol
      // bounds also cover the unpainted gaps between strokes of each glyph.
      const bounds = h
        ? {
            x: h.x + h.width / 2 - 155,
            y: box.y - 45,
            width: 310,
            height: box.height + 90,
            rx: 65,
            class: "note-hit",
          }
        : {
            x: box.x - 30,
            y: box.y - 30,
            width: box.width + 60,
            height: box.height + 60,
            class: "symbol-hit",
          };
      for (const [key, value] of Object.entries(bounds))
        area.setAttribute(key, value);
      g.prepend(area);
    }
    this.needsHitAreas = false;
  }
  clear(name) {
    this.segments.forEach((s) => s.element.classList.remove(name));
  }
  paint(beat, name) {
    this.segments
      .filter((s) => s.attack === beat)
      .forEach((s) => s.element.classList.add(name));
  }
  reveal(group) {
    if (this.viewport.hidden || !group) return;
    const head = group.querySelector(".notehead") || group;
    const rect = head.getBoundingClientRect(),
      view = this.viewport.getBoundingClientRect();
    if (rect.right > view.right - 18 || rect.left < view.left + 8)
      this.viewport.scrollLeft += rect.left - view.left - view.width * 0.22;
    if (rect.top < view.top + 5 || rect.bottom > view.bottom - 12)
      this.viewport.scrollTop += rect.top - view.top - view.height * 0.3;
  }
  mark(note, timeBeat) {
    let played = null;
    if (note)
      for (const s of this.heads?.get(note.beat) || []) {
        if (s.written <= timeBeat + 0.0001) played = s.element;
      }
    if (!note && Number.isFinite(timeBeat))
      played =
        this.rests?.find(
          (r) => r.beat <= timeBeat && timeBeat < r.beat + r.duration,
        )?.element || null;
    if (played === this.active) return;
    this.active?.classList.remove("sounding");
    this.active = played;
    if (played) {
      played.classList.add("sounding");
      this.reveal(played);
    }
  }
  problem(beat) {
    this.clear("trouble");
    this.paint(beat, "trouble");
    this.reveal(this.segments.find((s) => s.attack === beat)?.element);
  }
}
