import { Analyzer } from "./analyzer.js";

class VoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.analyzer = new Analyzer(
      new WebAssembly.Instance(options.processorOptions.module),
      sampleRate,
    );
    this.origin = null;
    this.send = (frame) => {
      frame.time += this.origin;
      this.port.postMessage(frame);
    };
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      if (this.origin === null) this.origin = currentFrame / sampleRate;
      this.analyzer.push(channel, this.send);
    } else {
      // Reset timestamp origin if the track temporarily disconnects.
      this.origin = null;
      this.analyzer.count = 0;
    }
    return true;
  }
}
registerProcessor("choirbench-voice", VoiceProcessor);
