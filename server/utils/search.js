// utils/search.js
//
// Lightweight TF-IDF + cosine similarity implementation in plain JS.
// Used for:
//   (a) Free-text listing search  (controller: listingController.list)
//   (b) KNN-style "similar listings" recommendations
//       (controller: listingController.similar)
//
// No Python / scikit-learn dependency — the entire ML scope for this
// project (per the project spec) is TF-IDF + cosine, which is small
// enough to run inline in the Node process.
//
// Public API:
//   tokenize(text)                    -> string[]
//   tfidfIndex([{id, text}, ...])     -> { idf: Map, vecs: Map<id, Map> }
//   queryVec(query, idf)              -> Map<term, weight>
//   cosine(vecA, vecB)                -> number in [0, 1]
//

const STOPWORDS = new Set([
  "the","a","an","and","or","but","if","then","else","for","to","of","in","on",
  "at","by","with","from","as","is","are","was","were","be","been","being",
  "this","that","these","those","it","its","i","you","he","she","we","they",
  "my","your","his","her","our","their","me","him","us","them","do","does",
  "did","has","have","had","will","would","can","could","should","may","might",
  "not","no","so","than","too","very","just","also","into","about","over","under",
  "book","notes","note","pdf" // domain-generic: appear in almost every listing
]);

function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length >= 2 && !STOPWORDS.has(w));
}

/**
 * Build a TF-IDF index over a collection of documents.
 * @param {Array<{id: string, text: string}>} docs
 * @returns {{ idf: Map<string, number>, vecs: Map<string, Map<string, number>> }}
 */
function tfidfIndex(docs) {
  const N = Math.max(docs.length, 1);
  const df = new Map();       // term -> # docs containing it
  const tfPerDoc = new Map(); // docId -> Map(term -> raw count)

  for (const { id, text } of docs) {
    const toks = tokenize(text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    tfPerDoc.set(String(id), tf);
    for (const term of tf.keys()) df.set(term, (df.get(term) || 0) + 1);
  }

  // IDF = ln(1 + N / (1 + df))   (smoothed)
  const idf = new Map();
  for (const [term, dfi] of df) {
    idf.set(term, Math.log(1 + N / (1 + dfi)));
  }

  // Per-doc TF-IDF vectors (L2-normalized).
  const vecs = new Map();
  for (const [docId, tf] of tfPerDoc) {
    const vec = new Map();
    let norm = 0;
    const docLen = Array.from(tf.values()).reduce((a, b) => a + b, 0) || 1;
    for (const [term, count] of tf) {
      const w = (count / docLen) * (idf.get(term) || 0);
      vec.set(term, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [term, w] of vec) vec.set(term, w / norm);
    vecs.set(docId, vec);
  }

  return { idf, vecs };
}

/**
 * Build a TF-IDF-weighted query vector using a precomputed IDF map.
 * @param {string} query
 * @param {Map<string, number>} idf
 * @returns {Map<string, number>} L2-normalized vector
 */
function queryVec(query, idf) {
  const toks = tokenize(query);
  if (!toks.length) return new Map();
  const tf = new Map();
  for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);

  const vec = new Map();
  let norm = 0;
  for (const [term, count] of tf) {
    // If the term was never seen in the corpus, fall back to a small IDF
    // so that exact matches still score above zero on near-empty indexes.
    const w = (count / toks.length) * (idf.get(term) ?? 1);
    vec.set(term, w);
    norm += w * w;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [term, w] of vec) vec.set(term, w / norm);
  return vec;
}

/**
 * Cosine similarity of two sparse Map<term, weight> vectors.
 * Assumes both are L2-normalized, so this is just the dot product.
 */
function cosine(a, b) {
  if (!a || !b || a.size === 0 || b.size === 0) return 0;
  // Iterate the smaller map for speed.
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [term, w] of small) {
    const w2 = big.get(term);
    if (w2) dot += w * w2;
  }
  return dot;
}

module.exports = { tokenize, tfidfIndex, queryVec, cosine };
