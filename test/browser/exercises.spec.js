import { test, expect } from "@playwright/test";

// Inspect rendered pitch before a zero-gain speaker output.
async function visit(page) {
  await page.addInitScript(() => {
    const NativeContext = window.AudioContext;
    window.exerciseProbe = { micRequests: 0, contexts: [] };
    window.AudioContext = class extends NativeContext {
      constructor(...args) {
        super(...args);
        this.meter = this.createAnalyser();
        this.meter.fftSize = 4096;
        const mute = this.createGain();
        mute.gain.value = 0;
        this.meter.connect(mute).connect(super.destination);
        window.exerciseProbe.contexts.push(this);
      }
      get destination() {
        return this.meter;
      }
    };
    window.exerciseProbe.measure = (pcm, sampleRate) => {
      let energy = 0;
      const rises = [];
      for (let i = 1; i < pcm.length; i++) {
        energy += pcm[i] ** 2;
        if (pcm[i - 1] < 0 && pcm[i] >= 0) rises.push(i);
      }
      return {
        rms: Math.sqrt(energy / pcm.length),
        hz:
          rises.length < 2
            ? 0
            : (sampleRate * (rises.length - 1)) / (rises.at(-1) - rises[0]),
      };
    };
    window.exerciseProbe.read = () => {
      const context = window.exerciseProbe.contexts.at(-1);
      if (!context || context.state === "closed") return { rms: 0, hz: 0 };
      const pcm = new Float32Array(context.meter.fftSize);
      context.meter.getFloatTimeDomainData(pcm);
      return window.exerciseProbe.measure(pcm, context.sampleRate);
    };
    MediaDevices.prototype.getUserMedia = async () => {
      window.exerciseProbe.micRequests++;
      throw new Error("Unexpected microphone request");
    };
  });
  await page.goto("./");
  await expect(page).toHaveTitle("Handel It · Hallelujah");
  await page.getByRole("link", { name: "Vocal exercises" }).click();
  await expect(page).toHaveTitle("Vocal exercises · Handel It");
  await expect(page.getByRole("link", { name: "Handel It", exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Vocal exercises" }),
  ).toBeVisible();
}

function hear(page, hz) {
  return expect
    .poll(
      async () => {
        const sound = await page.evaluate(() => window.exerciseProbe.read());
        return sound.rms > 0.015 && Math.abs(sound.hz - hz) < 1.5;
      },
      { intervals: [40, 60, 80] },
    )
    .toBe(true);
}

test("choose a comfortable tenor key, hear the rising third, then sing it independently and rest", async ({
  page,
}) => {
  await visit(page);
  const pitch = page.getByLabel("Starting pitch", { exact: true });
  await pitch.selectOption({ label: "A3" });
  await page.getByRole("button", { name: "Hear starting pitch" }).click();
  await hear(page, 220);
  await expect(page.getByRole("status")).toHaveText("Ready");
  await page.getByLabel("Exercise", { exact: true }).selectOption("up");
  await pitch.selectOption({ label: "G3" });
  await page.getByLabel("Tempo").selectOption("84");
  await expect(page.locator("#range")).toContainText("G3 → B3");
  await page.getByRole("button", { name: "Start exercise" }).click();
  await expect(page.getByRole("status")).toHaveText("Listen to the guide");
  await hear(page, 196);
  await hear(page, 246.94);
  await expect(page.getByRole("status")).toHaveText("Get ready");
  await expect(page.getByRole("status")).toHaveText(
    "Your turn · glide up on “oh”",
  );
  await expect
    .poll(() => page.evaluate(() => window.exerciseProbe.read().rms))
    .toBeLessThan(0.001);
  await expect(page.getByRole("status")).toHaveText("Rest");
  await expect(page.getByRole("status")).toContainText("Finished");
  await expect(
    page.getByRole("button", { name: "Start exercise" }),
  ).toBeEnabled();
  expect(await page.evaluate(() => window.exerciseProbe.micRequests)).toBe(0);
  await page.getByText("What did the research measure?").click();
  await expect(
    page.getByText("Their effect on tenor muscle strength is unknown."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to Hallelujah" }).click();
  await expect(page.getByRole("heading", { name: "Hallelujah" })).toBeVisible();
});

test("keep each glide in range, change an uncomfortable key mid-model, and stop at will", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await visit(page);
  const exercise = page.getByLabel("Exercise", { exact: true });
  const pitch = page.getByLabel("Starting pitch", { exact: true });
  await pitch.selectOption({ label: "C3" });
  await exercise.selectOption("down");
  await expect(pitch).toHaveValue("52");
  await expect(page.locator("#range")).toContainText("E3 → C3");
  await page.getByLabel("Tempo").selectOption("84");
  await page.getByRole("button", { name: "Start exercise" }).click();
  await hear(page, 164.81);
  await hear(page, 130.81);
  await pitch.selectOption({ label: "D4" });
  await expect(page.getByRole("status")).toHaveText("Ready");
  expect(
    await page.evaluate(() => window.exerciseProbe.contexts.at(-1).state),
  ).toBe("closed");
  await exercise.selectOption("up");
  await expect(page.locator("#range")).toContainText("C4 → E4");
  await pitch.selectOption({ label: "B3" });
  await expect(page.locator("#range")).toContainText("B3 → D♯4");
  await exercise.selectOption("steady");
  await pitch.selectOption({ label: "C4" });
  await page.getByRole("button", { name: "Start exercise" }).click();
  await hear(page, 261.63);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toHaveText("Stopped");
  await expect(
    page.getByRole("button", { name: "Hear starting pitch" }),
  ).toBeEnabled();
  expect(
    await page.evaluate(() =>
      window.exerciseProbe.contexts.every(
        (context) => context.state === "closed",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("sing all four gestures in a guided set and take a fresh breath between the five scale notes", async ({
  page,
}) => {
  await visit(page);
  // Render the actual Web Audio graph offline. Advance its display clock
  // independently so load on a CI runner cannot skip a short rest.
  await page.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        this.renderer = new OfflineAudioContext(1, 72 * 24000, 24000);
        this.currentTime = 0;
        this.state = "suspended";
        window.setClock = this;
      }
      get destination() {
        return this.renderer.destination;
      }
      createOscillator() {
        return this.renderer.createOscillator();
      }
      createGain() {
        return this.renderer.createGain();
      }
      async resume() {
        this.state = "running";
      }
      async close() {
        this.state = "closed";
      }
    };
  });
  const pitch = page.getByLabel("Starting pitch", { exact: true });
  await pitch.selectOption({ label: "B3" });
  await expect(
    page.getByRole("button", { name: "Start full set · A3" }),
  ).toBeEnabled();
  await pitch.selectOption({ label: "F3" });
  await page.getByLabel("Tempo").selectOption("84");
  await page.getByRole("button", { name: "Start full set · F3" }).click();
  const rounds = [
    ["Steady vowel", 174.61],
    ["Upward glide", 174.61],
    ["Downward glide", 220],
    ["Hold 1 of 5 · F3", 174.61],
    ["Hold 2 of 5 · G3", 196],
    ["Hold 3 of 5 · A3", 220],
    ["Hold 4 of 5 · B♭3", 233.08],
    ["Hold 5 of 5 · C4", 261.63],
  ];
  await expect(page.getByRole("status")).toHaveText("Listen to the guide");
  await page.evaluate(async () => {
    const buffer = await window.setClock.renderer.startRendering();
    window.setPcm = buffer.getChannelData(0);
  });
  const beat = 60 / 84;
  const seek = (time) =>
    page.evaluate((seconds) => {
      window.setClock.currentTime = seconds;
    }, time);
  const measure = (start, duration = 0.18) =>
    page.evaluate(
      ([s, d]) => {
        const rate = window.setClock.renderer.sampleRate;
        return window.exerciseProbe.measure(
          window.setPcm.subarray(
            Math.round(s * rate),
            Math.round((s + d) * rate),
          ),
          rate,
        );
      },
      [start, duration],
    );
  for (const [index, [label, hz]] of rounds.entries()) {
    const start = 0.04 + 12 * index * beat;
    await seek(start + 0.3 * beat);
    await expect(page.locator("#round")).toHaveText(
      "Full set · " + (index + 1) + " of 8 · " + label,
    );
    await expect(page.getByRole("status")).toHaveText("Listen to the guide");
    const first = await measure(start + 0.3 * beat);
    const last = await measure(start + 3.4 * beat);
    expect(first.rms).toBeGreaterThan(0.015);
    expect(Math.abs(first.hz - hz)).toBeLessThan(1.5);
    const endHz = index === 1 ? 220 : index === 2 ? 174.61 : hz;
    expect(Math.abs(last.hz - endHz)).toBeLessThan(1.5);
    await seek(start + 4.2 * beat);
    await expect(page.getByRole("status")).toHaveText("Get ready");
    for (const n of [4, 5]) {
      const click = await measure(start + n * beat + 0.018, 0.018);
      expect(click.rms).toBeGreaterThan(0.02);
      expect(Math.abs(click.hz - 620)).toBeLessThan(5);
    }
    await seek(start + 6.2 * beat);
    await expect(page.getByRole("status")).toContainText("Your turn");
    const quiet = await measure(start + 6 * beat, 5.99 * beat);
    expect(quiet.rms).toBeLessThan(0.0001);
    await seek(start + 10.2 * beat);
    await expect(page.getByRole("status")).toHaveText("Rest");
  }
  await seek(0.04 + 96.1 * beat);
  await expect(page.getByRole("status")).toContainText("Finished");
  expect(await page.evaluate(() => window.setClock.state)).toBe("closed");
  expect(await page.evaluate(() => window.exerciseProbe.micRequests)).toBe(0);
});

test("choose the five-note exercise alone, stop between holds, and stop a full set without resuming", async ({
  page,
}) => {
  await visit(page);
  const exercise = page.getByLabel("Exercise", { exact: true });
  await exercise.selectOption("holds");
  await page
    .getByLabel("Starting pitch", { exact: true })
    .selectOption({ label: "A3" });
  await expect(page.locator("#range")).toHaveText("A3 · B3 · C♯4 · D4 · E4");
  await page.getByLabel("Tempo").selectOption("84");
  await page.getByRole("button", { name: "Start exercise" }).click();
  await expect(page.locator("#round")).toHaveText("Hold 1 of 5 · A3");
  await hear(page, 220);
  await expect(page.getByRole("status")).toHaveText("Rest", { timeout: 10000 });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Stopped");
  await expect(page.locator("#round")).toBeHidden();
  await page.getByRole("button", { name: "Start full set · A3" }).click();
  await expect(page.locator("#round")).toHaveText(
    "Full set · 1 of 8 · Steady vowel",
  );
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(
    await page.evaluate(() =>
      window.exerciseProbe.contexts.every(
        (context) => context.state === "closed",
      ),
    ),
  ).toBe(true);
  await expect(page.locator("#range")).toHaveText("A3 · B3 · C♯4 · D4 · E4");
});
