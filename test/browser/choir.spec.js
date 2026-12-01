import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { sing } from "../singer.js";
import { getPassage, concertHz } from "../../public/practice.js";
import { practicePassages } from "../../public/passages.js";
const score = JSON.parse(
  readFileSync(
    new URL("../../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);

// Substitute only the physical transducer. The browser schedules independently
// rendered PCM on a MediaStream and runs the shipped AudioWorklet + WASM code.
async function instrument(page, { deny = false, agc = false } = {}) {
  await page.addInitScript(
    ({ deny, agc }) => {
      const Native = window.AudioContext;
      let ac, streamOut;
      window.audioProbe = { streams: [], requests: 0, output: [] };
      window.AudioContext = class extends Native {
        constructor(options) {
          super(options);
          ac = this;
          // Keep the real render clock and graph running with silent speaker output.
          // The independent microphone fixture still feeds its MediaStream at full level.
          this.silentOutput = this.createGain();
          this.silentOutput.gain.value = 0;
          this.silentOutput.connect(super.destination);
        }
        get destination() {
          return this.silentOutput;
        }
        createOscillator() {
          const osc = super.createOscillator(),
            begin = osc.start.bind(osc);
          osc.start = (at = 0) => {
            window.audioProbe.output.push([osc.frequency.value, at]);
            if (streamOut && osc.frequency.value === 740) {
              const cues = window.audioProbe.output.filter(([f]) => f === 740);
              if (cues.length === 3 && window.fixture) {
                const { encoded, rate, bpm } = window.fixture;
                const raw = Uint8Array.from(atob(encoded), (c) =>
                  c.charCodeAt(0),
                );
                const pcm = new Float32Array(raw.buffer);
                const buffer = ac.createBuffer(1, pcm.length, rate);
                buffer.copyToChannel(pcm, 0);
                const voice = ac.createBufferSource();
                voice.buffer = buffer;
                voice.connect(streamOut);
                window.audioProbe.onset = at + 60 / bpm;
                voice.start(window.audioProbe.onset - 0.45);
              }
            }
            return begin(at);
          };
          return osc;
        }
      };
      MediaDevices.prototype.getUserMedia = async () => {
        window.audioProbe.requests++;
        window.audioProbe.firstDisplayMs = null;
        window.audioProbe.onset = Infinity;
        window.audioProbe.observer?.disconnect();
        window.audioProbe.observer = new MutationObserver(() => {
          if (
            document
              .querySelector("#readout")
              .textContent.includes("centered") &&
            ac.currentTime >= window.audioProbe.onset
          ) {
            window.audioProbe.firstDisplayMs =
              (ac.currentTime - window.audioProbe.onset) * 1000;
            window.audioProbe.observer.disconnect();
          }
        });
        window.audioProbe.observer.observe(document.querySelector("#readout"), {
          childList: true,
        });
        window.audioProbe.output = [];
        if (deny)
          throw new DOMException("Permission denied", "NotAllowedError");
        streamOut = ac.createMediaStreamDestination();
        window.singIntoFixture?.(ac, streamOut);
        const track = streamOut.stream.getAudioTracks()[0];
        track.getSettings = () => ({
          autoGainControl: agc,
          noiseSuppression: false,
          echoCancellation: false,
        });
        window.audioProbe.streams.push(track);
        return streamOut.stream;
      };
    },
    { deny, agc },
  );
  await page.goto("./");
  await expect(page.locator("#sing")).toBeEnabled();
}
async function tempo(page, value) {
  await page.locator("#tempo").fill(String(value));
  await expect(page.locator("#tempo-out")).toHaveText(value + " BPM");
}
async function setupSinger(page, { index = 0, bpm = 120, opts = {} } = {}) {
  const p = score.phrases[index];
  await feedSinger(
    page,
    getPassage(score, p, bpm),
    ((p.endBeat - p.startBeat) * 60) / bpm,
    bpm,
    opts,
  );
  await page.locator("#phrase").selectOption(String(index));
  await tempo(page, bpm);
}
async function feedSinger(page, passage, duration, bpm, opts = {}) {
  const rate = 24000;
  const samples = sing(passage, duration, rate, opts);
  const encoded = Buffer.from(samples.buffer).toString("base64");
  await page.evaluate(
    (f) => {
      window.fixture = f;
    },
    { encoded, rate, bpm },
  );
}
async function verdict(page, re) {
  await expect(page.locator("#verdict")).toHaveText(re, { timeout: 26000 });
  await expect(page.locator("#sing")).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.audioProbe.streams.every((t) => t.readyState === "ended"),
    ),
  ).toBe(true);
}
test("join two Hallelujahs, turn the engraved page at the seam, and open the larger section", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page);
  await page.getByRole("button", { name: "Rhythm", exact: true }).click();
  await page.locator("#guide").selectOption("off");
  await page.locator("#sing").click();
  await verdict(page, /entrances and holds/);
  await expect(page.locator("#progress")).toHaveText("One recall day");
  await page
    .getByRole("button", { name: "Join phrases 1–2", exact: true })
    .click();
  await expect(page.locator("#position")).toHaveText("Phrases 1–2 of 29");
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
  await page.locator("#guide").selectOption("on");
  await expect(page.locator("#staff > svg")).toHaveCount(2);
  const notes = getPassage(score, { startBeat: 12, endBeat: 27 }, 120);
  await feedSinger(page, notes, 7.5, 120);
  await page.locator("#sing").click();
  await expect(
    page.locator("#staff > svg").nth(1).locator(".sounding"),
  ).not.toHaveCount(0, { timeout: 14500 });
  await verdict(page, /entrances and holds/);
  await page
    .getByRole("button", { name: "Join phrases 1–3", exact: true })
    .click();
  await expect(page.locator("#staff > svg")).toHaveCount(3);
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
});
test("sing all 94 bars at concert tempo from the opening rest to the final fermata", async ({
  page,
}) => {
  test.setTimeout(255000);
  await page.setViewportSize({ width: 390, height: 844 });
  await instrument(page);
  await page.locator("#phrase").selectOption({ label: "Whole chorus" });
  await expect(page.locator("#tempo-out")).toHaveText("120 BPM");
  await page.getByRole("button", { name: "Rhythm", exact: true }).click();
  await expect(page.locator("#staff > svg")).toHaveCount(29);
  await expect(page.locator("#staff .notehead")).toHaveCount(391);
  const whole = practicePassages(score).at(-1);
  await feedSinger(page, getPassage(score, whole, 120), 188, 120);
  await page.locator("#sing").click();
  await expect(page.locator('#staff [data-written-beat="0"]')).toHaveClass(
    /sounding/,
    { timeout: 13000 },
  );
  await expect(
    page.locator("#staff > svg").last().locator(".sounding"),
  ).not.toHaveCount(0, { timeout: 205000 });
  expect(
    await page.locator("#staff").evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(0);
  await verdict(page, /sang the whole chorus at 120 BPM/);
  await expect(page.locator("#detail")).toContainText("All 29 phrases");
  await expect(page.locator("#join")).toBeHidden();
});
test("listen through the opening, correct a sharp entrance, then recover at a slower tempo", async ({
  page,
}) => {
  await instrument(page);
  // A cold network can load the DSP well after the context clock has started.
  await page.route("**/audio/detector.wasm", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 450));
    await route.continue();
  });
  await setupSinger(page, { opts: { detune: { 4: 75 } } });
  await page.locator("#listen").click();
  await expect(page.locator("#verdict")).toHaveText("Ready when you are.");
  expect(await page.evaluate(() => window.audioProbe.requests)).toBe(0);
  await page.locator("#sing").click();
  await verdict(page, /landed high/);
  // Time from synthetic singer onset to a DOM update, including the MediaStream bridge.
  const firstDisplayMs = await page.evaluate(
    () => window.audioProbe.firstDisplayMs,
  );
  expect(firstDisplayMs).toBeGreaterThan(0);
  expect(firstDisplayMs).toBeLessThan(200);
  console.log(
    "Opening F♯4, scheduled PCM onset to first centered display:",
    firstDisplayMs.toFixed(1),
    "ms",
  );
  await expect(page.locator("#detail")).toContainText("bar 5");
  await setupSinger(page, { bpm: 88, opts: { vibrato: 32 } });
  await page.locator("#sing").click();
  await verdict(page, /pitches are centered/);
  await page.locator("#action").click();
  await expect(
    page.getByRole("button", { name: "Rhythm", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
test("at-tempo unguided recall earns one day, survives reload and stays scoped to this phrase", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page, { opts: { offset: 0.13 } });
  await page.getByRole("button", { name: "Rhythm", exact: true }).click();
  await page.locator("#guide").selectOption("off");
  await page.locator("#sing").click();
  await expect(page.locator("#verdict")).toHaveText("Sing from memory.", {
    timeout: 9000,
  });
  await expect(page.locator("#chart")).toBeHidden();
  await verdict(page, /entrances and holds/);
  await expect(page.locator("#progress")).toHaveText("One recall day");
  await page.reload();
  await expect(page.locator("#progress")).toHaveText("One recall day");
  await page.locator("#next").click();
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
});
test("return to a whole phrase after two days, recall it cold, then repair a missed weekly review", async ({
  page,
}) => {
  const on = async (day) => page.clock.setFixedTime(new Date(2026, 2, day, 12));
  await on(7);
  await instrument(page);
  await setupSinger(page);
  await page.getByRole("button", { name: "Rhythm", exact: true }).click();
  await page.locator("#sing").click();
  await verdict(page, /entrances and holds/);
  const when = page.locator("#review-when");
  const card = page.locator("#review-start");
  const opening = score.phrases[0];
  const notes = getPassage(score, opening, 120);
  const duration = (opening.endBeat - opening.startBeat) / 2;
  await expect(when).toHaveText(/Mar 9/);
  await on(8);
  await page.reload();
  await expect(card).toBeHidden();
  await on(9);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(page.locator("#chart")).toBeHidden();
  await expect(page.locator("#lyrics")).toBeHidden();
  await expect(page.locator("#review-phrase")).toHaveText(opening.title);
  await feedSinger(page, notes, duration, 120);
  await card.click();
  await expect(page.locator("#verdict")).toHaveText("Sing from memory.", {
    timeout: 8000,
  });
  await expect(page.locator("#chart")).toBeHidden();
  await verdict(page, /entrances and holds/);
  await expect(when).toHaveText(/Mar 16/);
  await expect(page.locator("#guide")).toHaveValue("on");
  await expect(page.locator("#staff")).toBeVisible();
  await expect(page.locator("#progress")).toHaveText("One recall day");
  await on(16);
  await page.reload();
  await feedSinger(page, notes, duration, 120, { silent: true });
  await card.click();
  await verdict(page, /couldn’t hear/);
  await expect(card).toBeVisible();
  await expect(page.locator("#chart")).toBeHidden();
  await feedSinger(page, notes, duration, 120, { detune: { 4: 80 } });
  await card.click();
  await verdict(page, /landed high/);
  await expect(when).toHaveText(/Mar 18/);
  await expect(page.locator("#action")).toHaveText("Practice this figure");
  await expect(page.locator("#progress")).toHaveText("One recall day");
  await on(18);
  await page.reload();
  await page.getByRole("button", { name: "Study with score" }).click();
  await expect(page.locator("#staff")).toBeVisible();
  await expect(when).toHaveText(/Mar 19/);
  await expect(card).toBeHidden();
});
test("sing a grow, distinguish an opposite taper, and preserve the pitch-first correction", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page, { opts: { shapeIndex: 0, rampDb: 11 } });
  await page.getByRole("button", { name: "Dynamics", exact: true }).click();
  await page.locator("#shape").selectOption("grow");
  await page.locator("#sing").click();
  await verdict(page, /matched your exercise/);
  await page.locator("#shape").selectOption("taper");
  await page.locator("#sing").click();
  await verdict(page, /Shape the held vowel again/);
  await setupSinger(page, { opts: { transpose: -1200 } });
  await page.locator("#sing").click();
  await verdict(page, /octave below/);
});
test("automatic gain prevents a dynamics grade and an interrupted take releases the mic", async ({
  page,
}) => {
  await instrument(page, { agc: true });
  await setupSinger(page);
  await page.getByRole("button", { name: "Dynamics", exact: true }).click();
  await page.locator("#sing").click();
  await verdict(page, /can’t verify dynamics/);
  await page.locator("#sing").click();
  await expect(page.locator("#stop")).toBeVisible();
  await page.locator("#stop").click();
  await verdict(page, /Take stopped/);
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
});
test("a silent microphone hears no credit from the count-in or reference tone", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page, { opts: { silent: true } });
  await page.locator("#sing").click();
  await verdict(page, /couldn’t hear a clear singing voice/);
});
test("mobile singer denied mic access can still hear starting pitch, navigate and use the score", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await instrument(page, { deny: true });
  await page.locator("#sing").click();
  await verdict(page, /Microphone access is off/);
  await page.locator("#starting").click();
  await expect(page.locator("#verdict")).toHaveText("Ready when you are.");
  await page.locator("#phrase").selectOption("28");
  await expect(page.locator("#next")).toBeDisabled();
  await expect(page.locator("#position")).toHaveText("Phrase 29 of 29");
  const response = await page.request.get("score/hallelujah-tenor.pdf");
  expect((await response.body()).subarray(0, 4).toString()).toBe("%PDF");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the section leader hears a delayed second call, then the singer restores the rhythm", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page, { opts: { shifts: { 4: 0.14 } } });
  await page.getByRole("button", { name: "Rhythm", exact: true }).click();
  await page.locator("#sing").click();
  await verdict(page, /entrance was late/);
  await expect(page.locator("#detail")).toContainText("bar 5");
  await setupSinger(page, { opts: { offset: 0.18 } });
  await page.locator("#sing").click();
  await verdict(page, /entrances and holds/);
});

test("read the tenor staff, audition a dotted note, count a rest, and follow the actual syllables", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await instrument(page);
  const staff = page.locator("#staff");
  await expect(page.locator("#view-staff")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(staff.locator(".notehead")).toHaveCount(8);
  await expect(staff.locator(".syl")).toHaveCount(8);
  const first = staff.locator('[data-beat="12"]');
  await first.locator(".notehead").click();
  await expect(page.locator("#note-detail")).toContainText(
    "F♯ on the top line",
  );
  await expect(page.locator("#note-detail")).toContainText(
    "dotted quarter note (1½ beats)",
  );
  const output = await page.evaluate(() => window.audioProbe.output.at(-1)[0]);
  expect(Math.abs(output - concertHz(66))).toBeLessThan(0.01);
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator("#note-detail")).toContainText("bar 4, beat 2½");
  await staff.locator(".rest").first().click();
  await expect(page.locator("#note-detail")).toContainText("1 beat of silence");
  await staff.locator(".clef").click();
  await expect(page.locator("#note-detail")).toContainText("octave lower");
  await staff.locator(".keySig").click();
  await expect(page.locator("#note-detail")).toContainText(
    "every F and C sharp",
  );
  await page.locator("#listen").click();
  await expect(first).toHaveClass(/sounding/);
  await page.locator("#stop").click();
  await expect(staff.locator(".sounding")).toHaveCount(0);
  await page.locator("#phrase").selectOption("22");
  await expect(staff.locator('[data-beat="296"] .notehead')).toHaveCount(2);
  await expect(staff.locator("g.tie")).not.toHaveCount(0);
  await page.locator("#phrase").selectOption("28");
  await expect(staff.locator("g.fermata")).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("repair the second Hallelujah, retrieve it at tempo, then put it back in the full phrase", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page, { opts: { detune: { 4: 80 } } });
  await page.locator("#sing").click();
  await verdict(page, /landed high/);
  await expect(page.locator('#staff [data-beat="16"]')).toHaveClass(/trouble/);
  await page.locator("#view-pitch").click();
  await expect(page.locator("path.sung-trace")).toHaveAttribute("d", /M.+L/);
  const figure = { startBeat: 15, endBeat: 19 };
  // This expectation is taken from bars 4–5, independently of the app's figure picker.
  await feedSinger(page, getPassage(score, figure, 96), (4 * 60) / 96, 96);
  await page
    .getByRole("button", { name: "Practice this figure", exact: true })
    .click();
  await expect(page.locator("#verdict")).toHaveText("Listen to the figure.", {
    timeout: 5000,
  });
  await expect(page.locator("#position")).toHaveText("Echo · 96 BPM");
  await expect(page.locator('#staff [data-beat="12"]')).toHaveClass(/outside/);
  await verdict(page, /You matched the figure/);
  expect(
    await page.evaluate(
      () =>
        window.audioProbe.output.filter(
          ([f]) => Math.abs(f - 369.994) < 0.05 || Math.abs(f - 293.665) < 0.05,
        ).length,
    ),
  ).toBe(4);
  await feedSinger(page, getPassage(score, figure, 120), 2, 120);
  await page.getByRole("button", { name: "Try from memory" }).click();
  await expect(page.locator("#chart")).toBeHidden();
  await verdict(page, /Ready for the whole phrase/);
  expect(await page.evaluate(() => window.audioProbe.output.length)).toBe(4);
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
  const whole = score.phrases[0];
  await feedSinger(page, getPassage(score, whole, 120), 3.5, 120);
  await page.getByRole("button", { name: "Sing whole phrase" }).click();
  await verdict(page, /pitches are centered/);
  await expect(page.locator("#tempo-out")).toHaveText("120 BPM");
  await expect(page.locator("#position")).toHaveText("Phrase 1 of 29");
  await expect(page.locator("#staff .outside")).toHaveCount(0);
});

test("leave a selected-note drill during the model and resume the full score", async ({
  page,
}) => {
  await instrument(page);
  await setupSinger(page);
  await page.locator('#staff [data-beat="16"] .notehead').click();
  await page.locator("#practice-selection").click();
  await expect(page.locator("#verdict")).toHaveText("Listen to the figure.");
  await page.locator("#leave-drill").click();
  await expect(page.locator("#position")).toHaveText("Phrase 1 of 29");
  expect(
    await page.evaluate(() =>
      window.audioProbe.streams.every((t) => t.readyState === "ended"),
    ),
  ).toBe(true);
  await expect(page.locator("#staff .outside")).toHaveCount(0);
  await expect(page.locator("#progress")).toHaveText("No recall marks yet");
});

test("sing the printed forte, then soften for the printed piano at The kingdom of this world", async ({
  page,
}) => {
  await instrument(page);
  test.setTimeout(100000);
  async function prepareReference(hz) {
    await page.evaluate((hz) => {
      window.singIntoFixture = (context, input) => {
        delete window.singIntoFixture;
        const observer = new MutationObserver(() => {
          const mark = /^Sing (p|ff|f) ·/.exec(
            document.querySelector("#verdict").textContent,
          )?.[1];
          if (!mark) return;
          const voice = new OscillatorNode(context, { frequency: hz });
          const level = new GainNode(context, {
            gain: { p: 0.032, f: 0.13, ff: 0.255 }[mark],
          });
          voice.connect(level).connect(input);
          voice.start();
          voice.stop(context.currentTime + 1.8);
          if (mark === "ff") observer.disconnect();
        });
        observer.observe(document.querySelector("#verdict"), {
          childList: true,
        });
      };
    }, hz);
  }
  await prepareReference(329.63);
  await page.getByRole("button", { name: "Dynamics", exact: true }).click();
  await expect(page.locator("#shape")).toHaveValue("score");
  await page.locator("#staff .dynam").first().click();
  await expect(page.locator("#note-detail")).toContainText("forte");
  await page.locator("#set-levels").click();
  await expect(page.locator("#verdict")).toHaveText(
    "Your dynamic levels are ready.",
    { timeout: 14000 },
  );
  await setupSinger(page, { bpm: 120, opts: { gain: 0.2 } });
  await page.locator("#sing").click();
  await verdict(page, /matched the written dynamics/);
  await setupSinger(page, { index: 10, bpm: 120, opts: { gain: 0.2 } });
  await expect(page.locator('#staff [data-dynamic="p"]').first()).toBeVisible();
  await page.locator("#sing").click();
  await verdict(page, /Add a reference in this register/);
  await prepareReference(220);
  await page.getByRole("button", { name: /Set levels near/ }).click();
  await expect(page.locator("#verdict")).toHaveText(
    "Your dynamic levels are ready.",
    { timeout: 14000 },
  );
  await page.locator("#sing").click();
  await verdict(page, /Bring out the written p/);
  await setupSinger(page, { index: 10, bpm: 120, opts: { gain: 0.053 } });
  await page.locator("#sing").click();
  await verdict(page, /matched the written dynamics/);
});
