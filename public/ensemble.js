import { EnsembleTake } from "./audio/mixer.js";
import { applyMarkings } from "./dynamics.js";

const root = new URL("./ensemble/", import.meta.url);
async function catalog(section) {
  const response = await fetch(new URL(section + "/tracks.json", root));
  if (!response.ok) throw new Error("Could not load backing tracks.");
  return (await response.json()).tracks;
}

export class EnsemblePanel {
  constructor(panel, saved, save, play, part) {
    this.part = part;
    this.panel = panel;
    this.playButton = panel.querySelector("#play-mix");
    this.concertButton = panel.querySelector("#hear-concert");
    this.status = panel.querySelector("#mix-status");
    this.controls = panel.querySelector("#mix-tracks");
    this.presets = [...panel.querySelectorAll("[data-mix]")];
    this.selected = new Set(Array.isArray(saved) ? saved : [part]);
    this.save = save;
    this.playButton.onclick = play;
    for (const button of this.presets) {
      button.onclick = () => {
        for (const input of this.controls.querySelectorAll("input")) {
          const wanted =
            (input.value === part) === (button.dataset.mix === "solo");
          if (input.checked !== wanted) input.click();
        }
      };
    }
    panel.addEventListener("toggle", () => {
      if (panel.open) {
        this.load().catch(() => {});
        if (!this.concertInfo) {
          const cueFile = part === "tenor" ? "phrases" : part;
          this.concertInfo = fetch(new URL("performance/" + cueFile + ".json", root))
            .then((response) =>
              response.ok ? response.json() : Promise.reject(),
            )
            .then((cues) => {
              this.concertCues = cues;
              this.concertReady = true;
              this.concertButton.textContent = "Hear this phrase in concert";
              this.refresh();
            })
            .catch(() => {
              this.concertInfo = null;
              this.concertReady = true;
              this.concertButton.textContent = "Hear full performance";
              this.refresh();
            });
        }
      }
    });
    this.controls.onchange = (event) => {
      const input = event.target;
      if (input.type !== "checkbox") return;
      const id = input.value;
      if (input.checked) this.selected.add(id);
      else this.selected.delete(id);
      this.save([...this.selected]);
      this.refresh();
      const take = this.take;
      if (take)
        take.select(id, input.checked).catch(() => {
          if (this.take !== take || !input.checked) return;
          input.checked = false;
          this.selected.delete(id);
          this.save([...this.selected]);
          this.refresh();
          this.status.textContent =
            "Recording unavailable. Select the part to retry.";
        });
    };
  }
  load() {
    if (this.loading) return this.loading;
    this.status.textContent = "Loading parts…";
    this.loading = Promise.all([catalog("voices"), catalog("instruments")])
      .then(([voices, instruments]) => {
        this.tracks = [...voices, ...instruments];
        if (this.marks)
          applyMarkings(voices.find((v) => v.id === this.part).notes, this.marks);
        const groups = new Map();
        for (const track of this.tracks) {
          const group = voices.includes(track)
            ? "Voices"
            : track.group || "Orchestra";
          if (!groups.has(group)) {
            const fieldset = document.createElement("fieldset");
            const legend = document.createElement("legend");
            legend.textContent = group;
            fieldset.append(legend);
            this.controls.append(fieldset);
            groups.set(group, fieldset);
          }
          const label = document.createElement("label");
          const input = document.createElement("input");
          input.type = "checkbox";
          input.value = track.id;
          input.checked = this.selected.has(track.id);
          const rest = document.createElement("small");
          rest.textContent = "rests here";
          rest.hidden = true;
          label.append(input, document.createTextNode(track.label), rest);
          groups.get(group).append(label);
        }
        this.status.textContent = "";
        this.refresh();
      })
      .catch((error) => {
        this.loading = null;
        this.status.textContent = "Tracks unavailable. Reopen to retry.";
        throw error;
      });
    return this.loading;
  }
  refresh() {
    const chosen =
      this.tracks?.filter((track) => this.selected.has(track.id)) || [];
    const plays = (track) =>
      this.phrase &&
      track.notes.some(
        (note) =>
          note.beat < this.phrase.endBeat &&
          note.beat + note.duration > this.phrase.startBeat,
      );
    const audible = chosen.some(plays);
    this.playButton.disabled = !audible || this.busy;
    this.concertButton.disabled =
      Boolean(this.busy) || !this.phrase || !this.concertReady;
    if (this.concertReady)
      this.concertButton.textContent =
        !this.concertCues || this.phrase?.unit === "chorus"
          ? "Hear full performance"
          : this.phrase?.first < this.phrase?.last
            ? "Hear this section in concert"
            : "Hear this phrase in concert";
    for (const button of this.presets)
      button.disabled = !this.tracks || Boolean(this.busy && !this.take);
    this.controls.querySelectorAll("input").forEach((el) => {
      el.disabled = Boolean(this.busy && !this.take);
      const track = this.tracks.find((track) => track.id === el.value);
      el.parentElement.querySelector("small").hidden = plays(track);
    });
    if (this.tracks) {
      this.status.textContent = !chosen.length
        ? "Choose a part to hear."
        : !audible
          ? "The selected parts rest in this phrase."
          : "";
    }
  }
  setBusy(busy) {
    this.busy = busy;
    if (!busy && this.take) {
      this.take.close();
      this.take = null;
    }
    this.refresh();
  }
  set markings(marks) {
    this.marks = marks;
    const voice = this.tracks?.find((track) => track.id === this.part);
    if (voice) applyMarkings(voice.notes, marks);
  }
  async prepare(context, phrase, bpm) {
    const take = (this.take = new EnsembleTake(
      context,
      this.tracks,
      phrase,
      bpm,
    ));
    // Freeze the selection during the first load so the downbeat waits for
    // every chosen part. Later changes join on the same running audio clock.
    await Promise.all([...this.selected].map((id) => take.select(id, true)));
    return take;
  }
}
