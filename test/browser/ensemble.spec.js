import { test, expect } from "@playwright/test";

// Measure the real decoded mix directly before a silent speaker output.
async function mixerFixture(page) {
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    window.ensembleProbe = { micRequests: 0, contexts: 0, starts: [] };
    window.AudioContext = class extends Native {
      constructor(options) {
        super(options);
        const probe = window.ensembleProbe;
        probe.contexts++;
        this.meter = this.createAnalyser();
        const silent = this.createGain();
        silent.gain.value = 0;
        this.meter.connect(silent).connect(super.destination);
        probe.rms = () => {
          const pcm = new Float32Array(this.meter.fftSize);
          this.meter.getFloatTimeDomainData(pcm);
          return Math.sqrt(pcm.reduce((sum, v) => sum + v * v, 0) / pcm.length);
        };
      }
      get destination() {
        return this.meter;
      }
      createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => {
          window.ensembleProbe.starts.push(args);
          return start(...args);
        };
        return source;
      }
    };
    MediaDevices.prototype.getUserMedia = async () => {
      window.ensembleProbe.micRequests++;
      throw new DOMException(
        "Microphone denied in this fixture",
        "NotAllowedError",
      );
    };
  });
  await page.goto("./");
  await page.locator("#ensemble summary").click();
  await expect(page.locator("#mix-tracks input")).toHaveCount(12);
}
test("a full orchestral rehearsal schedules a short live window, stops cleanly, and renders late events offline", async ({
  page,
}) => {
  await mixerFixture(page);
  await page.locator("#phrase").selectOption({ label: "Whole chorus" });
  await page.getByRole("button", { name: "Everyone except tenor" }).click();
  await page.locator("#play-mix").click();
  await expect(page.locator("#verdict")).toHaveText("Sing with the ensemble.");
  const count = () => page.evaluate(() => window.ensembleProbe.starts.length);
  await expect.poll(count).toBeGreaterThan(2);
  expect(await count()).toBeLessThan(160);
  await expect
    .poll(() => page.evaluate(() => window.ensembleProbe.rms()))
    .toBeGreaterThan(0.001);
  const initial = await count();
  await expect.poll(count).toBeGreaterThan(initial);
  await page.locator("#stop").click();
  const stopped = await count();
  await page.waitForTimeout(450);
  expect(await count()).toBe(stopped);
  expect(await page.evaluate(() => window.ensembleProbe.micRequests)).toBe(0);
  const power = await page.evaluate(async () => {
    const { EnsembleTake } = await import("./audio/mixer.js");
    const catalog = await (await fetch("./ensemble/voices/tracks.json")).json();
    const track = {
      ...catalog.tracks[0],
      notes: [{ midi: 64, beat: 34, duration: 1 }],
    };
    const ac = new OfflineAudioContext(1, 18 * 16000, 16000);
    const take = new EnsembleTake(
      ac,
      [track],
      { startBeat: 0, endBeat: 36 },
      120,
    );
    await take.select(track.id, true);
    take.start(0);
    const out = await ac.startRendering();
    const data = out.getChannelData(0);
    const rms = (t) =>
      Math.sqrt(
        data.slice(t * 16000, t * 16000 + 1600).reduce((s, v) => s + v * v, 0) /
          1600,
      );
    take.close();
    return [rms(1), rms(17.2)];
  });
  expect(power[0]).toBe(0);
  expect(power[1]).toBeGreaterThan(0.001);
});
test("hear tenor alone, enter on a sounding violin part, and leave the guide out while singing", async ({
  page,
}) => {
  const files = [];
  page.on("request", (req) => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.endsWith(".wav")) files.push(pathname);
  });
  await mixerFixture(page);
  const tenor = page.getByRole("checkbox", { name: "Tenor", exact: true });
  const violin = page.getByRole("checkbox", { name: "Violin I", exact: true });
  await expect(tenor).toBeChecked();
  await expect(page.locator("#mix-tracks input:checked")).toHaveCount(1);
  await expect(
    page.locator("label").filter({ hasText: "Timpani" }),
  ).toContainText("rests here");
  expect(files).toHaveLength(0);
  await page.locator("#phrase").selectOption("22");
  await page.locator("#tempo").fill("48");
  await page.locator("#play-mix").click();
  await expect(page.locator("#verdict")).toHaveText("Sing with the ensemble.");
  const volume = () => page.evaluate(() => window.ensembleProbe.rms());
  await expect.poll(volume).toBeGreaterThan(0.005);
  expect(files.length).toBeGreaterThan(0);
  expect(files.every((f) => f.includes("/ensemble/voices/tenor-"))).toBe(true);
  await tenor.uncheck();
  await expect.poll(volume).toBeLessThan(0.0001);
  await violin.check();
  await expect.poll(volume).toBeGreaterThan(0.003);
  expect(files.some((f) => f.includes("/instruments/samples/violin-"))).toBe(
    true,
  );
  expect(await page.evaluate(() => window.ensembleProbe.contexts)).toBe(1);
  await page.locator("#stop").click();
  await page.reload();
  await page.locator("#ensemble summary").click();
  await expect(violin).toBeChecked();
  await expect(tenor).not.toBeChecked();
  await page.getByRole("button", { name: "Everyone except tenor" }).click();
  await expect(page.locator("#mix-tracks input:checked")).toHaveCount(11);
  await page.getByRole("button", { name: "Tenor only" }).click();
  await expect(page.locator("#mix-tracks input:checked")).toHaveCount(1);
  await expect(tenor).toBeChecked();
  await page.locator("#sing").click();
  await expect(page.locator("#verdict")).toHaveText(
    "Microphone access is off.",
  );
  expect(await page.evaluate(() => window.ensembleProbe.starts.length)).toBe(0);
});

test("stop while a backing recording is loading, then retry the same phrase", async ({
  page,
}) => {
  await mixerFixture(page);
  let release, started;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const requested = new Promise((resolve) => {
    started = resolve;
  });
  await page.route("**/ensemble/voices/*.wav", async (route) => {
    started();
    await waiting;
    await route.continue();
  });
  await page.locator("#play-mix").click();
  await requested;
  await page.locator("#stop").click();
  release();
  await expect(page.locator("#verdict")).toHaveText("Take stopped.");
  expect(await page.evaluate(() => window.ensembleProbe.starts.length)).toBe(0);
  await page.locator("#play-mix").click();
  await expect(page.locator("#verdict")).toHaveText("Sing with the ensemble.");
  await expect
    .poll(() => page.evaluate(() => window.ensembleProbe.rms()))
    .toBeGreaterThan(0.002);
  expect(await page.evaluate(() => window.ensembleProbe.micRequests)).toBe(0);
  await page.locator("#stop").click();
});

test("listen to the sung closing phrase at the conductor’s tempo and stop before a graded take", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const Native = window.Audio;
    window.Audio = class extends Native {
      constructor(...args) {
        super(...args);
        this.muted = true;
        window.performancePlayer = this;
      }
    };
  });
  await mixerFixture(page);
  await page.locator("#phrase").selectOption("28");
  const cueResponse = await page.request.get(
    "ensemble/performance/phrases.json",
  );
  expect(cueResponse.ok()).toBe(true);
  const closing = (await cueResponse.json()).at(-1);
  expect(closing.start).toBeGreaterThan(195);
  const header = await page.request.get("ensemble/performance/hallelujah.ogg", {
    headers: { Range: "bytes=0-3" },
  });
  expect(header.status()).toBe(206);
  expect((await header.body()).toString()).toBe("OggS");
  await page
    .getByRole("button", { name: "Hear this phrase in concert" })
    .click();
  await expect(page.locator("#verdict")).toHaveText(
    "Listen to the concert choir.",
  );
  await expect
    .poll(() => page.evaluate(() => window.performancePlayer.currentTime))
    .toBeGreaterThan(closing.start + 0.1);
  expect(await page.evaluate(() => window.ensembleProbe.micRequests)).toBe(0);
  await page.locator("#stop").click();
  expect(await page.evaluate(() => window.performancePlayer.paused)).toBe(true);
  await expect(page.locator("#sing")).toBeVisible();
  await page
    .getByRole("button", { name: "Hear this phrase in concert" })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.performancePlayer.readyState))
    .toBeGreaterThan(1);
  await page.evaluate((end) => {
    window.performancePlayer.currentTime = end - 0.2;
  }, closing.end);
  await expect(page.locator("#verdict")).toHaveText("Ready when you are.");
  expect(await page.evaluate(() => window.performancePlayer.paused)).toBe(true);
});
