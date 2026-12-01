import { concertHz } from "../practice.js";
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
      if (!this.closed) onFrame(e.data);
    };
    this.processor.onprocessorerror = () => this.onLoss?.();
    track.onended = () => this.onLoss?.();
    this.input = ac.createMediaStreamSource(stream);
    this.input.connect(this.processor);
    // The processor writes no output. Monitoring a singer here would create feedback.
    this.processor.connect(ac.destination);
  }
  tone(hz, start, length, gain = 0.13, type = "triangle") {
    const ac = this.context,
      osc = ac.createOscillator(),
      env = ac.createGain();
    const end = start + length;
    osc.type = type;
    osc.frequency.value = hz;
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + Math.min(0.016, length / 5));
    env.gain.setValueAtTime(gain, Math.max(start + 0.017, end - 0.04));
    env.gain.linearRampToValueAtTime(0, end);
    osc.connect(env).connect(ac.destination);
    osc.start(start);
    osc.stop(end);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
  }
  reference(notes, origin) {
    for (const n of notes)
      this.tone(
        concertHz(n.midi),
        origin + n.start,
        Math.max(0.055, n.length - 0.035),
      );
  }
  count(origin, beat) {
    for (let i = 0; i < 4; i++)
      this.tone(i === 0 ? 1050 : 740, origin + i * beat, 0.046, 0.095, "sine");
  }
  close() {
    this.closed = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.processor?.port.close();
    this.processor?.disconnect();
    this.input?.disconnect();
    if (this.context.state !== "closed") this.context.close().catch(() => {});
  }
}
