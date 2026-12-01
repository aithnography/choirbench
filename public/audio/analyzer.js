// The reusable core accepts arbitrary PCM block sizes. Audio and fixture tests share it.
export class Analyzer {
  constructor(instance, sampleRate) {
    this.core = instance.exports;
    this.rate = sampleRate;
    const factor = Math.max(1, Math.round(sampleRate / 12000));
    this.core.configure(sampleRate, factor);
    this.input = new Float32Array(
      this.core.memory.buffer,
      this.core.input_ptr(),
      128,
    );
    const filter = new Float32Array(
      this.core.memory.buffer,
      this.core.fir_ptr(),
      63,
    );
    const cutoff = 0.44 / factor;
    let sum = 0;
    for (let i = 0; i < filter.length; i++) {
      const offset = i - 31;
      const sinc = offset
        ? Math.sin(2 * Math.PI * cutoff * offset) / (Math.PI * offset)
        : 2 * cutoff;
      filter[i] = sinc * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 62));
      sum += filter[i];
    }
    for (let i = 0; i < filter.length; i++) filter[i] /= sum;
    this.delay = this.core.delay_samples();
    this.hop = Math.round(sampleRate / 100);
    this.count = 0;
    this.energy = 0;
    this.peak = 0;
    this.levels = new Float32Array(8);
    this.peaks = new Float32Array(8);
    this.frame = 0;
  }

  push(samples, emit) {
    let offset = 0;
    while (offset < samples.length) {
      const n = Math.min(
        128,
        samples.length - offset,
        this.hop - (this.count % this.hop),
      );
      for (let i = 0; i < n; i++) {
        const x = samples[offset + i];
        this.input[i] = x;
        this.energy += x * x;
        this.peak = Math.max(this.peak, Math.abs(x));
      }
      this.core.ingest(n);
      this.count += n;
      offset += n;
      if (this.count % this.hop) continue;
      const slot = this.frame % 8;
      this.levels[slot] = Math.sqrt(this.energy / this.hop);
      this.peaks[slot] = this.peak;
      this.energy = 0;
      this.peak = 0;
      const delayHops = Math.round(this.delay / this.hop - 0.5);
      const aligned = (slot - delayHops + 8) % 8;
      this.frame++;
      if (this.count < 2 * this.delay) continue;
      const rms = this.levels[aligned];
      const hz = rms > 0.0005 ? this.core.estimate() : 0;
      emit({
        time: (this.count - this.delay) / this.rate,
        hz,
        confidence: hz ? this.core.confidence() : 0,
        db: 20 * Math.log10(Math.max(rms, 1e-6)),
        peak: this.peaks[aligned],
      });
    }
  }
}
