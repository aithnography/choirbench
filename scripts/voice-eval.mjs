// Usage: node scripts/voice-eval.mjs <cache-directory>
// The audio and annotations stay in this explicit cache, outside the web app.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { Analyzer } from '../public/audio/analyzer.js';

// To reproduce a historical scorer, pass its local ES module as argument 3.
const newParts = process.argv.includes('--new-parts');
const historicalScorer = process.argv.slice(3).find(arg => arg !== '--new-parts');
const scoringModule = historicalScorer ? pathToFileURL(resolve(historicalScorer)) : new URL('../public/practice.js', import.meta.url);
const { evaluate, findAttacks, median } = await import(scoringModule);

const archive = 'https://zenodo.org/records/2649950/files/ChoralSingingDataset.zip';
const tracks = newParts ? [
  {
    id: 'CSD_ER_soprano_1',
    wav: [308597226, 19799603, '5ce4501af99277e0d84f3ae3fa8382b344446123384c2d69342f17afde167b3c'],
    notes: [1071131313, 3024, 'ac7a7689166c94f3631c5372a924e644574d691f360b3f79a4d52590b7edca13'],
    f0: [328396947, 265810, 'e0f5fcb8648daafb4f99cc4f093823933d0f8c356ce8e89612a09ea701e3f96d'],
  },
  {
    id: 'CSD_ER_alto_1',
    wav: [20958543, 20308923, '4053e48288a8c4baaddf57f2d4fa5f9587670a7bce402d3f0cf26f75094bc3d6'],
    notes: [20430310, 1689, '1410aaacf2351cb72d8745defd4074fc89c4e16db3b56452944fe6732de3e67e'],
    f0: [41267581, 262831, '0c20ec64a5438ed245b25887e05287dc2fedac23c17c056780ec4a125a04365d'],
  },
  {
    id: 'CSD_ER_bass_1',
    wav: [288165184, 20171416, '3c02640eb09cd631ff12ba77f02442f33ac6b722c86d7b137e5870dd4bd622ba'],
    notes: [1071128719, 2471, '8e9d67eb2202537620cf4014700cace0ed7110ab90b7a1145195032c5e1e9208'],
    f0: [308336715, 260392, '9e7b39e22afaa8c0cc44725316e23feeb43991e2f67e8cfdecc88bb70d7e71c0'],
  },
] : [
  {
    id: 'CSD_ER_tenor_1',
    wav: [205853079, 20823740, '22e53dde7a6ff47f1e27435922fe2ff33a76cec11a8511c8a21d43f6c5ea73b8'],
    notes: [1071125788, 2811, 'dbaf1523c780825d0ad6fd483d8797b2ae453f2087a43ab09310c12e72f9e9b8'],
    f0: [226676935, 264746, 'ffa07822bf73a3264c0678abc374add675d7e08db1eac9e7504397b891365b9b'],
  },
  {
    id: 'CSD_ND_tenor_2',
    wav: [1024150628, 15756245, 'e1b391b567a22b4f8f3f82c2cbebedc6f0c4129abb030c2125e277581de453bd'],
    notes: [1071156280, 3727, '24533d7c90f2cd2058b7e189f39d49844d6a14aa34abafd604d2ea7df04746ad'],
    f0: [1039906989, 204896, '9eaba87b27267195334a8c539a0b907d5de1328f429157f6bc0ac9105f3119fc'],
  },
  {
    id: 'CSD_LI_tenor_3',
    wav: [704445546, 27359338, '05cc24583c833b267d1f2a8f0b2109818ebc00cfcfa2336dc33bd099dc8e36a0'],
    notes: [1071140213, 2846, 'fd4c1197c68d2bb85502f22589e88ba6ca1721a1445b8578b3c764424d21b0e8'],
    f0: [731805000, 349143, '65a71d0dbcc5f60ce279c543345181473ff9d9e101c7948966d03f54a8bd941e'],
  },
  {
    id: 'CSD_ND_tenor_4',
    wav: [1055444944, 15475730, '62e54fdbe6d9db544379665dbeb9e14208dedec48da4b3bfc6f66137a1b797e3'],
    notes: [1071156280, 3727, '24533d7c90f2cd2058b7e189f39d49844d6a14aa34abafd604d2ea7df04746ad'],
    f0: [1070920790, 204877, 'de5933b7d2f2f92a2b42b594fa272df5b0f86ed23674e1b2d1c02e8ee1cbfb1b'],
  },
];

const cache = process.argv[2];
if (!cache) throw new Error('Provide a local cache directory for the optional research recordings.');
await mkdir(cache, { recursive: true });

// Bounded requests avoid very large partial responses on long research tracks.
const run = promisify(execFile);
async function range(start, size) {
  const { stdout } = await run('curl', [
    '-fsSL', '--retry', '2', '--max-time', '150', '--max-filesize', String(size),
    '--range', [start, start + size - 1].join('-'), archive + '?range=' + start + '-' + size,
  ], { encoding: 'buffer', maxBuffer: size + 1024 });
  if (stdout.length !== size) throw new Error('Incomplete archive range at ' + start);
  return stdout;
}

async function fetchMember(start, size) {
  const block = 1024 * 1024;
  const chunks = [];
  for (let pos = 0; pos < size; pos += 4 * block) {
    const batch = [];
    for (let i = pos; i < Math.min(pos + 4 * block, size); i += block) {
      batch.push(range(start + i, Math.min(block, size - i)));
    }
    chunks.push(...await Promise.all(batch));
  }
  return inflateRawSync(Buffer.concat(chunks), { maxOutputLength: 40 * 1024 * 1024 });
}

async function member(track, extension) {
  const name = extension === 'notes' ? track.id.replace(/_\d+$/, '_notes.lab') : track.id + '.' + extension;
  const [start, length, expectedHash] = track[extension];
  const path = join(cache, name);
  let bytes;
  let downloaded = false;
  try {
    bytes = await readFile(path);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    bytes = await fetchMember(start, length);
    downloaded = true;
  }
  if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) {
    throw new Error('Unexpected SHA256 for ' + path);
  }
  if (downloaded) await writeFile(path, bytes);
  return bytes;
}

function decodeWav(buffer) {
  // Read the v5 mono float WAVE format directly, including non-audio chunks.
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected RIFF/WAVE');
  }
  let rate;
  for (let p = 12; p + 8 <= buffer.length;) {
    const name = buffer.toString('ascii', p, p + 4);
    const size = buffer.readUInt32LE(p + 4);
    const start = p + 8;
    if (name === 'fmt ') {
      if (buffer.readUInt16LE(start) !== 3 || buffer.readUInt16LE(start + 2) !== 1 ||
          buffer.readUInt16LE(start + 14) !== 32) throw new Error('Expected mono float32');
      rate = buffer.readUInt32LE(start + 4);
    }
    if (name === 'data' && rate) {
      const samples = new Float32Array(size / 4);
      for (let i = 0; i < samples.length; i++) samples[i] = buffer.readFloatLE(start + 4 * i);
      return { rate, samples };
    }
    p = start + size + size % 2;
  }
  throw new Error('Missing audio data');
}

function percent(count, total) {
  return Number((100 * count / total).toFixed(2));
}

function compare(frames, reference) {
  const errors = [];
  let index = 0, voiced = 0, unvoiced = 0, falseVoiced = 0;
  for (const {time, hz} of frames) {
    while (index + 1 < reference.length &&
           time > (reference[index][0] + reference[index + 1][0]) / 2) index++;
    const [timestamp, target] = reference[index];
    if (Math.abs(timestamp - time) > 0.003) continue;
    if (target > 0) {
      voiced++;
      if (hz > 0) errors.push(Math.abs(1200 * Math.log2(hz / target)));
    } else {
      unvoiced++;
      if (hz > 0) falseVoiced++;
    }
  }
  if (!voiced || !unvoiced || !errors.length) throw new Error('Insufficient aligned frames');
  errors.sort((a, b) => a - b);
  return {
    voicedReferenceFrames: voiced, unvoicedReferenceFrames: unvoiced,
    coveragePercent: percent(errors.length, voiced),
    rawPitchWithin25CentsPercent: percent(errors.filter(e => e <= 25).length, voiced),
    rawPitchWithin50CentsPercent: percent(errors.filter(e => e <= 50).length, voiced),
    medianAbsoluteCentsWhenBothVoiced: Number(errors[Math.floor(errors.length / 2)].toFixed(2)),
    falseVoicedPercent: percent(falseVoiced, unvoiced),
  };
}

// One detected attack can match one section note, in chronological order.
function compareAttacks(attacks, notes) {
  let detected = 0, expected = 0;
  const deviations = [];
  while (detected < attacks.length && expected < notes.length) {
    const delta = attacks[detected] - notes[expected][0];
    if (delta < -0.08) detected++;
    else if (delta > 0.08) expected++;
    else {
      deviations.push(Math.abs(delta) * 1000);
      detected++;
      expected++;
    }
  }
  return {
    annotatedSectionNotes: notes.length,
    detectedAttacks: attacks.length,
    precisionAt80msPercent: percent(deviations.length, attacks.length),
    recallAt80msPercent: percent(deviations.length, notes.length),
    f1At80msPercent: percent(2 * deviations.length, attacks.length + notes.length),
    medianMatchedErrorMs: Number(median(deviations).toFixed(2)),
  };
}

// Self-consistency check: ask the scorer to reproduce the recorded singer's
// own pitch centers at the section's annotated times, five notes at a time.
function replayWindows(frames, reference, notes, roomDb) {
  const results = {};
  let skipped = 0;
  const perturbed = { pitch: {}, timing: {} };
  for (let i = 0; i + 5 <= notes.length; i += 5) {
    const origin = notes[i][0];
    const passage = notes.slice(i, i + 5).map(([time, , length], beat) => {
      const pitches = reference.filter(([t, f]) => f > 0 && t > time + 0.2 * length && t < time + 0.8 * length);
      const hz = median(pitches.map(row => row[1]));
      return { beat, start: time - origin, length, midi: 69 + 12 * Math.log2(hz / 440), lyric: 'vowel' };
    });
    if (passage.some(note => !Number.isFinite(note.midi))) {
      skipped++;
      continue;
    }
    const duration = passage.at(-1).start + passage.at(-1).length;
    const audio = frames.filter(f => f.time >= origin - 0.15 && f.time <= origin + duration + 0.08)
      .map(f => ({ ...f, time: f.time - origin }));
    const assess = targets => evaluate({ notes: targets, frames: audio, bpm: 94, focus: 'rhythm', noiseDb: roomDb, duration });
    const review = assess(passage);
    const key = review.stage + '/' + review.kind;
    results[key] = (results[key] ?? 0) + 1;
    // Introduce one known conflict into an otherwise accepted performance.
    // Preserve the release and surrounding notes on a displaced entrance.
    if (review.kind === 'pass') {
      const targetIndex = 2;
      const target = passage[targetIndex];
      for (const type of ['pitch', 'timing']) {
        if (type === 'timing' && target.length < 0.36) continue;
        const changed = type === 'pitch' ? { ...target, midi: target.midi + 1 } :
          { ...target, start: target.start + 0.18, length: target.length - 0.18 };
        const trial = assess(passage.map((n, j) => j === targetIndex ? changed : n));
        const stage = type === 'pitch' ? 'pitch' : 'rhythm';
        const category = trial.kind === 'pass' ? 'passed' :
          trial.kind === 'retry' && trial.stage === stage && trial.noteIndex === targetIndex ? 'localized' : 'otherFeedback';
        perturbed[type][category] = (perturbed[type][category] ?? 0) + 1;
      }
    }
  }
  return { skippedNoReference: skipped, outcomes: results, perturbationsOfAcceptedWindows: perturbed };
}

let module;
for (const track of tracks) {
  const { rate, samples } = decodeWav(await member(track, 'wav'));
  const reference = (await member(track, 'f0')).toString().trim().split(/\r?\n/)
    .map(line => line.trim().split(/\s+/).map(Number));
  module ??= await WebAssembly.compile(await readFile(new URL('../public/audio/detector.wasm', import.meta.url)));
  const analyzer = new Analyzer(new WebAssembly.Instance(module), rate);
  const frames = [];
  for (let i = 0; i < samples.length; i += 128) {
    analyzer.push(samples.subarray(i, i + 128), frame => frames.push(frame));
  }
  const notes = (await member(track, 'notes')).toString().trim().split(/\r?\n/)
    .map(line => line.trim().split(/\s+/).map(Number));
  const roomDb = median(frames.filter(f => f.time < 0.5).map(f => f.db));
  const floor = Math.max(-64, roomDb + 9);
  const gated = frames.map(f => (f.db < floor || f.confidence < 0.85) ? {...f, hz: 0} : f);
  console.log(JSON.stringify({ track: track.id, durationSeconds: +(samples.length / rate).toFixed(2),
    floorDb: +floor.toFixed(1), pitch: compare(gated, reference),
    rhythm: compareAttacks(findAttacks(frames, floor), notes),
    fiveNoteSelfConsistency: replayWindows(frames, reference, notes, roomDb) }, null, 2));
}
