import { Session } from "./audio/session.js";
import { barAudio, replayBar } from "./audio/take-replay.js";

export class ReplayPanel {
  constructor(panel, optIn) {
    this.panel = panel;
    this.optIn = optIn;
    this.bars = panel.querySelector("select");
    this.play = panel.querySelector("[data-compare]");
    this.stopButton = panel.querySelector("[data-end]");
    this.status = panel.querySelector("[role=status]");
    this.play.onclick = () => this.compare();
    this.stopButton.onclick = () => this.stop();
    this.bars.onchange = () => this.stop();
    optIn.checked = false;
    optIn.onchange = () => {
      if (!optIn.checked) this.clear();
    };
    panel.querySelector("[data-delete]").onclick = () => this.clear();
  }
  clear() {
    this.stop();
    const wasAvailable = Boolean(this.take);
    this.take = null;
    if (wasAvailable) this.onClear?.();
    this.panel.hidden = true;
    this.bars.replaceChildren();
  }
  stop() {
    clearTimeout(this.timer);
    this.player?.close();
    this.player = null;
    this.stopButton.hidden = true;
    this.play.disabled = false;
    this.status.textContent = "";
  }
  offer(recording, phrase, notes, tempo, markedBeat) {
    this.clear();
    if (!recording || !this.optIn.checked) return;
    this.take = { ...recording, phrase, notes, tempo };
    const first = Math.floor(phrase.startBeat / 4) + 1,
      last = Math.ceil(phrase.endBeat / 4);
    for (let bar = first; bar <= last; bar++)
      this.bars.add(new Option("Bar " + bar, bar));
    this.bars.value = Math.floor((markedBeat ?? notes[0].beat) / 4) + 1;
    this.panel.hidden = false;
  }
  hasBar(bar) {
    return (
      this.take &&
      bar >= Math.floor(this.take.phrase.startBeat / 4) + 1 &&
      bar <= Math.ceil(this.take.phrase.endBeat / 4)
    );
  }
  async compare(bar = Number(this.bars.value)) {
    if (!this.take) return;
    this.stop();
    this.bars.value = bar;
    let player;
    try {
      player = this.player = new Session();
      this.play.disabled = true;
      this.stopButton.hidden = false;
      await player.context.resume();
      if (player !== this.player) return;
      const take = this.take;
      const excerpt = replayBar(take.phrase, bar, take.tempo, take.notes);
      const buffer = barAudio(player.context, take, excerpt);
      if (!buffer) throw new Error("Missing bar audio");
      const start = player.context.currentTime + 0.06;
      player.reference(excerpt.model, start);
      const source = player.context.createBufferSource();
      source.buffer = buffer;
      source.connect(player.context.destination);
      const response = start + excerpt.length + 0.4;
      source.start(response);
      this.status.textContent = excerpt.model.length
        ? "Model · bar " + bar
        : "Model · written rest";
      this.timer = setTimeout(
        () => {
          if (player === this.player)
            this.status.textContent = "Your take · bar " + bar;
        },
        (response - player.context.currentTime) * 1000,
      );
      source.onended = () => {
        if (player === this.player) this.stop();
      };
    } catch {
      if (!player || player === this.player) {
        this.stop();
        this.status.textContent = "Playback unavailable. Try again.";
      }
    }
  }
}
