import { modelGain } from "../dynamics.js";
import { scheduleAhead } from "./timeline.js";

// A score beat is a quarter note. Each part shares one transport origin.
// Decoded recordings are reusable across takes. Failed downloads can be retried.
const decoded = new Map();
function recording(context, url) {
  if (!decoded.has(url)) {
    const promise = fetch(new URL("../" + url, import.meta.url))
      .then((response) => {
        if (!response.ok) throw new Error("Recording unavailable: " + url);
        return response.arrayBuffer();
      })
      .then((bytes) => context.decodeAudioData(bytes))
      .catch((error) => {
        decoded.delete(url);
        throw error;
      });
    decoded.set(url, promise);
  }
  return decoded.get(url);
}

export function phraseEvents(track, phrase, bpm) {
  const seconds = 60 / bpm;
  return track.notes.flatMap((note) => {
    const end = Math.min(note.beat + note.duration, phrase.endBeat);
    if (note.beat >= phrase.endBeat || end <= phrase.startBeat) return [];
    const sample = track.samples.reduce((nearest, item) =>
      Math.abs(item.midi - note.midi) < Math.abs(nearest.midi - note.midi)
        ? item
        : nearest,
    );
    return [
      {
        start: (note.beat - phrase.startBeat) * seconds,
        end: (end - phrase.startBeat) * seconds,
        rate: 2 ** ((note.midi - sample.midi) / 12),
        level:
          ((note.velocity ?? 96) / 127) *
          ((modelGain[note.dynamic] ?? modelGain.f) / modelGain.f),
        sample,
      },
    ];
  });
}

export class EnsembleTake {
  constructor(context, tracks, phrase, bpm) {
    this.context = context;
    this.layers = new Map();
    this.origin = null;
    this.duration = ((phrase.endBeat - phrase.startBeat) * 60) / bpm;
    this.sources = new Set();
    this.closed = false;
    this.master = context.createDynamicsCompressor();
    this.master.threshold.value = -9;
    this.master.ratio.value = 8;
    this.master.connect(context.destination);
    for (const track of tracks) {
      const bus = context.createGain();
      bus.gain.value = 0;
      bus.connect(this.master);
      const gain = 0.7 * (track.gain ?? 0.75);
      this.layers.set(track.id, {
        bus,
        gain,
        cursor: 0,
        events: phraseEvents(track, phrase, bpm),
      });
    }
  }

  async select(id, enabled) {
    const layer = this.layers.get(id);
    if (!layer || this.closed) return;
    layer.enabled = enabled;
    layer.bus.gain.setTargetAtTime(
      enabled ? layer.gain : 0,
      this.context.currentTime,
      0.006,
    );
    if (!enabled) return;
    if (!layer.buffers) {
      const samples = [
        ...new Set(layer.events.map((event) => event.sample.url)),
      ];
      const pairs = await Promise.all(
        samples.map(async (url) => [url, await recording(this.context, url)]),
      );
      if (this.closed) return;
      layer.buffers = new Map(pairs);
    }
    if (!this.closed && this.origin !== null && layer.enabled)
      this.schedule(layer, this.through);
  }

  start(at) {
    this.origin = at;
    this.stopScheduling = scheduleAhead(
      this.context,
      at + this.duration,
      (through) => {
        this.through = through;
        for (const layer of this.layers.values())
          if (layer.enabled && layer.buffers) this.schedule(layer, through);
      },
    );
  }

  schedule(layer, through) {
    while (layer.cursor < layer.events.length) {
      const event = layer.events[layer.cursor];
      const ideal = this.origin + event.start;
      if (ideal > through) break;
      layer.cursor++;
      const at = Math.max(this.context.currentTime + 0.004, this.origin, ideal);
      const end = this.origin + event.end;
      if (end - at <= 0.008) continue;
      const { sample, rate } = event;
      const buffer = layer.buffers.get(sample.url);
      let offset = Math.max(0, (at - ideal) * rate);
      const loop =
        sample.loopEnd > sample.loopStart &&
        sample.loopEnd <= buffer.duration + 0.001;
      if (loop && offset >= sample.loopEnd) {
        offset =
          sample.loopStart +
          ((offset - sample.loopStart) % (sample.loopEnd - sample.loopStart));
      }
      if (offset >= buffer.duration) continue;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.loop = loop;
      if (loop) {
        source.loopStart = sample.loopStart;
        source.loopEnd = sample.loopEnd;
      }
      const env = this.context.createGain();
      const fade = Math.min(0.018, (end - at) / 3);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(event.level, at + Math.min(0.007, fade));
      env.gain.setValueAtTime(event.level, end - fade);
      env.gain.linearRampToValueAtTime(0, end);
      source.connect(env).connect(layer.bus);
      this.sources.add(source);
      source.onended = () => {
        this.sources.delete(source);
        source.disconnect();
        env.disconnect();
      };
      source.start(at, offset);
      source.stop(end);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stopScheduling?.();
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.master.disconnect();
  }
}
