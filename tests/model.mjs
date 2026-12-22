// Loads the vendored model in Node.
import { readFileSync } from 'node:fs';
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { makeTokenizer, embed } from '../engine/embed.js';
import { PROTOTYPES } from '../engine/prototypes.js';

const file = (path) => new URL(`../vendor/model/${path}`, import.meta.url);

export async function loadModel() {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(file('model.onnx')));
  const tokenize = makeTokenizer(readFileSync(file('vocab.txt'), 'utf8'));
  const encode = (text) => embed(ort, session, tokenize, text);
  const prototypes = {};
  for (const [id, list] of Object.entries(PROTOTYPES)) {
    prototypes[id] = [];
    for (const text of list) prototypes[id].push(await encode(text));
  }
  const vectorsFor = async (rows) => {
    const vectors = new Map();
    for (const r of rows) vectors.set(r.id, await encode(r.text));
    return vectors;
  };
  return { encode, prototypes, vectorsFor };
}
