import { Analyzer } from "./analyzer.js";

class VoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.analyzer = new Analyzer(
      new WebAssembly.Instance(options.processorOptions.module),
      sampleRate,
    );
    this.blockOrigin = 0;
    this.send = (frame) => {
      frame.time += this.blockOrigin;
      this.port.postMessage(frame);
    };
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      // Anchor the analyzer's local sample count to THIS render quantum. Some
      // engines deliver an initial callback with an earlier clock during setup.
      // Latching that first timestamp can move every later entrance by the
      // worklet download time. Per-quantum anchoring also survives input gaps.
      this.blockOrigin = (currentFrame - this.analyzer.count) / sampleRate;
      this.analyzer.push(channel, this.send);
    }
    return true;
  }
}
registerProcessor("choirbench-voice", VoiceProcessor);
