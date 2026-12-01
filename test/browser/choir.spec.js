import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { sing } from "../singer.js";
import { getPassage } from "../../public/practice.js";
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
  const p = score.phrases[index],
    rate = 24000;
  const samples = sing(
    getPassage(score, p, bpm),
    ((p.endBeat - p.startBeat) * 60) / bpm,
    rate,
    opts,
  );
  const encoded = Buffer.from(samples.buffer).toString("base64");
  await page.evaluate(
    (f) => {
      window.fixture = f;
    },
    { encoded, rate, bpm },
  );
  await page.locator("#phrase").selectOption(String(index));
  await tempo(page, bpm);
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
