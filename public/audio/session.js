import { concertHz } from "../practice.js";
import { modelGain } from "../dynamics.js";
import { scheduleAhead } from "./timeline.js";
const base = new URL(".", import.meta.url);
let compiled;
function detector() {
  compiled ??= fetch(new URL("detector.wasm", base))
    .then(async (r) => {
      if (!r.ok) throw new Error("The pitch detector could not be loaded.");
      return WebAssembly.compile(await r.arrayBuffer());
    })
    .catch((err) => {
      compiled = null;
      throw err;
    });
  return compiled;
}
export class Session {
  constructor() {
    this.context = new AudioContext({ latencyHint: "interactive" });
    this.closed = false;
  }
  async microphone(onFrame) {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error("Microphone input requires HTTPS or localhost.");
    const ac = this.context;
    // Request access directly from the practice gesture.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
      },
    });
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    const settings = track.getSettings();
    this.inputId = settings.deviceId || "";
    this.dynamicsOK =
      settings.autoGainControl === false &&
      settings.noiseSuppression === false &&
      settings.echoCancellation === false;
    const [module] = await Promise.all([
      detector(),
      ac.audioWorklet.addModule(new URL("processor.js", base)),
    ]);
    if (this.closed) return;
    this.processor = new AudioWorkletNode(ac, "choirbench-voice", {
      processorOptions: { module },
      numberOfOutputs: 1,
    });
    this.processor.port.onmessage = (e) => {
      if (this.closed) return;
      if (e.data.kind === "pcm") this.capture?.chunks.push(e.data);
      else if (e.data.kind === "captured") {
        if (this.capture) {
          const take = this.capture;
          let next = 0;
          take.complete =
            take.chunks.every(({ offset, used }) => {
              if (offset !== next) return false;
              next += used;
              return true;
            }) && next === take.length;
        }
      } else onFrame(e.data);
    };
    this.processor.onprocessorerror = () => this.onLoss?.();
    track.onended = () => this.onLoss?.();
    this.input = ac.createMediaStreamSource(stream);
    this.input.connect(this.processor);
    // The processor writes no output. Monitoring a singer here would create feedback.
    this.processor.connect(ac.destination);
  }
  captureTake(at, duration) {
    const rate = this.context.sampleRate;
    const start = Math.round(at * rate);
    const length = Math.round(duration * rate);
    this.capture = { rate, length, chunks: [], complete: false };
    this.processor.port.postMessage({
      kind: "capture",
      start,
      end: start + length,
    });
  }
  tone(
    hz,
    start,
    length,
    gain = 0.13,
    type = "triangle",
    continuation = [],
    envelope = [],
  ) {
    const ac = this.context,
      osc = ac.createOscillator(),
      env = ac.createGain();
    const end = start + length;
    osc.type = type;
    osc.frequency.value = hz;
    for (const change of continuation)
      osc.frequency.setValueAtTime(change.hz, change.at);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + Math.min(0.016, length / 5));
    for (const point of envelope)
      env.gain.exponentialRampToValueAtTime(point.gain, point.at);
    env.gain.setValueAtTime(
      envelope.at(-1)?.gain ?? gain,
      Math.max(start + 0.017, end - 0.04),
    );
    env.gain.linearRampToValueAtTime(0, end);
    osc.connect(env).connect(ac.destination);
    osc.start(start);
    osc.stop(end);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
  }
  reference(notes, origin, exercise = null) {
    if (!notes.length) return;
    let i = 0;
    const end = origin + notes.at(-1).start + notes.at(-1).length;
    this.stopReference?.();
    this.stopReference = scheduleAhead(this.context, end, (through) => {
      while (i < notes.length && origin + notes[i].start <= through) {
        const first = notes[i++];
        const syllable = [first];
        while (
          i < notes.length &&
          notes[i].lyric === "—" &&
          Math.abs(
            notes[i].start - syllable.at(-1).start - syllable.at(-1).length,
          ) < 0.001
        )
          syllable.push(notes[i++]);
        const start = origin + first.start;
        const last = syllable.at(-1);
        const length = Math.max(
          0.055,
          last.start + last.length - first.start - 0.035,
        );
        if (this.context && start + length <= this.context.currentTime)
          continue;
        const continuation = syllable
          .slice(1)
          .map((n) => ({ at: origin + n.start, hz: concertHz(n.midi) }));
        const target =
          exercise && syllable.find((n) => n.beat === exercise.beat);
        let gain = modelGain[first.dynamic] ?? 0.13;
        const envelope = [];
        if (target && exercise.shape !== "steady" && target.length > 0.15) {
          const initial = exercise.shape === "grow" ? 0.075 : 0.17;
          const final = exercise.shape === "grow" ? 0.17 : 0.075;
          if (target === first) gain = initial;
          else envelope.push({ at: origin + target.start, gain: initial });
          envelope.push({
            at: Math.min(
              start + length - 0.045,
              origin + target.start + target.length - 0.08,
            ),
            gain: final,
          });
        }
        this.tone(
          concertHz(first.midi),
          start,
          length,
          gain,
          "triangle",
          continuation,
          envelope,
        );
      }
    });
  }
  count(origin, beat) {
    for (let i = 0; i < 4; i++)
      this.tone(i === 0 ? 1050 : 740, origin + i * beat, 0.046, 0.095, "sine");
  }
  close() {
    this.closed = true;
    this.capture = null;
    this.stopReference?.();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.processor?.port.close();
    this.processor?.disconnect();
    this.input?.disconnect();
    if (this.context.state !== "closed") this.context.close().catch(() => {});
  }
}
