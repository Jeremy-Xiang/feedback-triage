// Runs the model off the main thread so the page stays responsive.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { makeTokenizer, embed } from '../engine/embed.js';
import { PROTOTYPES } from '../engine/prototypes.js';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;

const asset = async (name) => {
  const res = await fetch(new URL(`../vendor/model/${name}`, import.meta.url));
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res;
};

let model;
async function loadModel() {
  const [bytes, vocab] = await Promise.all([
    asset('model.onnx').then((r) => r.arrayBuffer()),
    asset('vocab.txt').then((r) => r.text()),
  ]);
  const session = await ort.InferenceSession.create(new Uint8Array(bytes));
  const tokenize = makeTokenizer(vocab);
  const encode = (text) => embed(ort, session, tokenize, text);
  const prototypes = {};
  for (const [id, list] of Object.entries(PROTOTYPES)) {
    prototypes[id] = [];
    for (const text of list) prototypes[id].push(await encode(text));
  }
  return { encode, prototypes };
}

// Jobs run one after another: the runtime cannot run two at once.
// Only the newest job matters, so older ones stop early.
let queue = Promise.resolve();
let latest = 0;
const YIELD_EVERY = 5;
self.onmessage = ({ data: { job, rows } }) => {
  latest = job;
  queue = queue.then(async () => {
    try {
      model ??= loadModel();
      const { encode, prototypes } = await model;
      const vectors = new Map();
      for (const [i, row] of rows.entries()) {
        // Give a newer job's message a chance to arrive.
        if (i % YIELD_EVERY === 0) await new Promise((resolve) => setTimeout(resolve));
        if (job !== latest) return self.postMessage({ job, cancelled: true });
        vectors.set(row.id, await encode(row.text));
        if (i % 20 === 0) self.postMessage({ job, done: i, total: rows.length });
      }
      self.postMessage({ job, vectors, prototypes });
    } catch (err) {
      model = undefined;
      self.postMessage({ job, error: String(err.message || err) });
    }
  });
};
