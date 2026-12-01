// The worklet receives a future audio-clock window only after explicit opt-in.
// Transfer mono PCM in chunks, keeping the render path allocation-free between sends.
export class CaptureWindow {
  constructor(start, end, emit) {
    this.start = start;
    this.end = end;
    this.emit = emit;
    this.chunk = null;
  }
  push(channel, frame) {
    const from = Math.max(0, this.start - frame);
    const until = Math.min(channel.length, this.end - frame);
    for (let i = from; i < until; i++) {
      const offset = frame + i - this.start;
      if (!this.chunk) {
        this.offset = offset;
        this.used = 0;
        this.chunk = new Int16Array(Math.min(8192, this.end - frame - i));
      } else if (this.offset + this.used !== offset) {
        this.flush();
        i--;
        continue;
      }
      this.chunk[this.used++] = Math.round(
        Math.min(1, Math.max(-1, channel[i])) * 32767,
      );
      if (this.used === this.chunk.length) this.flush();
    }
    if (frame + channel.length >= this.end) {
      if (this.chunk) this.flush();
      return true;
    }
    return false;
  }
  flush() {
    this.emit(this.offset, this.chunk, this.used);
    this.chunk = null;
  }
}

export function replayBar(passage, bar, tempo, notes) {
  const startBeat = Math.max(passage.startBeat, (bar - 1) * 4);
  const endBeat = Math.min(passage.endBeat, bar * 4);
  const beat = 60 / tempo;
  const model = notes
    .filter((n) => n.beat < endBeat && n.beat + n.duration > startBeat)
    .map((n) => ({
      ...n,
      start: (Math.max(n.beat, startBeat) - startBeat) * beat,
      length:
        (Math.min(n.beat + n.duration, endBeat) - Math.max(n.beat, startBeat)) *
        beat,
    }));
  return {
    offset: (startBeat - passage.startBeat) * beat,
    length: (endBeat - startBeat) * beat,
    model,
  };
}

export function barAudio(context, take, bar) {
  const from = Math.round(bar.offset * take.rate);
  const length = Math.min(
    take.length - from,
    Math.round(bar.length * take.rate),
  );
  if (length < 1) return null;
  const audio = context.createBuffer(1, length, take.rate);
  const output = audio.getChannelData(0);
  for (const { offset, pcm, used } of take.chunks) {
    const begin = Math.max(from, offset),
      end = Math.min(from + length, offset + used);
    for (let i = begin; i < end; i++)
      output[i - from] = pcm[i - offset] / 32767;
  }
  return audio;
}
