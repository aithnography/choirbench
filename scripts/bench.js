import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { Analyzer } from "../public/audio/analyzer.js";
const wasm = new WebAssembly.Module(
  readFileSync(
    process.env.CHOIRBENCH_WASM ||
      new URL("../public/audio/detector.wasm", import.meta.url),
  ),
);
const analyzer = new Analyzer(new WebAssembly.Instance(wasm), 48000);
const block = new Float32Array(128);
const costs = [],
  analyzeCosts = [],
  errors = [];
let phase = 0,
  first = null,
  sung = 0,
  expected = 0;
const hzList = [73.416, 97.999, 110, 146.832, 220, 349.228, 440, 523.251, 783.991, 880];
for (let k = 0; k < 15000; k++) {
  const freq = hzList[Math.floor(k / 375) % hzList.length];
  for (let i = 0; i < block.length; i++) {
    phase += (2 * Math.PI * freq) / 48000;
    block[i] =
      0.25 * Math.sin(phase) +
      0.11 * Math.sin(2 * phase) +
      0.07 * Math.sin(3 * phase);
  }
  const t = performance.now();
  let detected = false;
  analyzer.push(block, (f) => {
    detected = true;
    if (!first && f.hz) first = analyzer.count / 48;
    if (k % 375 > 25) {
      expected++;
      if (f.hz) {
        sung++;
        errors.push(Math.abs(1200 * Math.log2(f.hz / freq)));
      }
    }
  });
  const elapsed = performance.now() - t;
  if (k > 750) {
    costs.push(elapsed);
    if (detected) analyzeCosts.push(elapsed);
  }
}
function pct(items, p) {
  return [...items].sort((a, b) => a - b)[Math.floor((items.length - 1) * p)];
}
console.log(
  JSON.stringify(
    {
      sampleRate: 48000,
      quantumFrames: 128,
      hopMs: 10,
      windowMs: +((2 * analyzer.delay) / 48).toFixed(2),
      firstEstimateMs: first,
      allQuantumP99Ms: +pct(costs, 0.99).toFixed(4),
      analysisQuantumP99Ms: +pct(analyzeCosts, 0.99).toFixed(4),
      worstQuantumMs: +Math.max(...costs).toFixed(4),
      voicedCoverage: sung / expected,
      steadyHarmonicP95Cents: +pct(errors, 0.95).toFixed(2),
    },
    null,
    2,
  ),
);

if (
  pct(analyzeCosts, 0.99) >= 128 / 48 ||
  sung / expected < 0.99 ||
  pct(errors, 0.95) > 5
)
  process.exitCode = 1;
