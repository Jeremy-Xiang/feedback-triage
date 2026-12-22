// Sentence embeddings with all-MiniLM-L6-v2. Same code in the browser worker and in Node.

// BERT uncased tokenizer: clean, lowercase, strip accents, split punctuation, then WordPiece.
export function makeTokenizer(vocabText, maxLen = 128) {
  const ids = new Map(vocabText.split('\n').map((t, i) => [t.trimEnd(), i]));
  const [cls, sep, unk] = ['[CLS]', '[SEP]', '[UNK]'].map((t) => ids.get(t));
  return (text) => {
    const words = String(text).toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
      .match(/[\p{P}$+<=>^`|~]|[^\s\p{P}$+<=>^`|~]+/gu) ?? [];
    const out = [cls];
    for (const word of words) {
      const pieces = [];
      let start = 0;
      while (start < word.length && word.length <= 100) {
        let end = word.length;
        let id;
        for (; end > start; end--) {
          id = ids.get((start ? '##' : '') + word.slice(start, end));
          if (id !== undefined) break;
        }
        if (id === undefined) break;
        pieces.push(id);
        start = end;
      }
      out.push(...(start === word.length ? pieces : [unk]));
    }
    return [...out.slice(0, maxLen - 1), sep];
  };
}

// One text at a time: padding would change int8 results depending on the batch.
export async function embed(ort, session, tokenize, text) {
  const ids = tokenize(text);
  const dims = [1, ids.length];
  const int64 = (values) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), dims);
  const feeds = { input_ids: int64(ids), attention_mask: int64(ids.map(() => 1)) };
  if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = int64(ids.map(() => 0));
  const output = (await session.run(feeds))[session.outputNames[0]];
  const size = output.dims.at(-1);
  const vec = new Float32Array(size);
  const pooled = output.dims.length === 2;
  const count = pooled ? 1 : ids.length;
  for (let t = 0; t < count; t++) for (let d = 0; d < size; d++) vec[d] += output.data[t * size + d];
  const norm = Math.hypot(...vec) || 1;
  return vec.map((x) => x / norm);
}
