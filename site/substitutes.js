// סל חכם – substitute suggestions for a product a store does not list.
// Example: no "white cheese 5% 750 g" -> suggest 500 g + 250 g of the same kind of white cheese 5%.
// Suggestions are shown only; they are not added to the basket total.
"use strict";

const HEB = "א-ת";
// A size in a product name: number + unit. Returns {amount, kind} in grams or millilitres.
const SIZE_RE = new RegExp(
  `(\\d+(?:[.,]\\d+)?)\\s*(ק"ג|קג|קילו|גרם|גר|ג|מ"ל|מל|מ|ליטר|ל)(?![${HEB}])`
);
const UNIT = {
  'ק"ג': [1000, "g"], "קג": [1000, "g"], "קילו": [1000, "g"],
  "גרם": [1, "g"], "גר": [1, "g"], "ג": [1, "g"],
  'מ"ל': [1, "ml"], "מל": [1, "ml"], "מ": [1, "ml"], "ליטר": [1000, "ml"], "ל": [1000, "ml"],
};
// Words that do not change what the product is.
const NOISE = new Set(["שומן", "גרם", "גר", "ג", "מל", "ליטר", "ל", "בדצ", "מהדרין", "בקופסה", "בגביע", "גביע", "יח", "מארז", "חדש"]);

function sizeOf(name) {
  if (/\d\s*[*x×]\s*\d/i.test(name)) return null; // multipacks like 10*25 g: skip
  const m = name.match(SIZE_RE);
  if (!m) return null;
  const [mult, kind] = UNIT[m[2]];
  return { amount: Math.round(parseFloat(m[1].replace(",", ".")) * mult), kind, text: m[0] };
}

// The words that say what the product is (without size, brand and filler words).
function kindWords(name, maker) {
  const m = name.match(SIZE_RE);
  let s = m ? name.replace(m[0], " ") : name;
  const brand = new Set(normalize(maker || "").split(" ").filter(Boolean));
  return new Set(
    normalize(s).split(" ").filter((w) => w && !NOISE.has(w) && !brand.has(w) && !/^\d+(\.\d+)?$/.test(w))
  );
}

const candidateCache = new Map(); // product code -> [{code, name, size, extra}]

// All products (any store) that are the same kind of product as `code`, with a size.
function candidatesFor(code) {
  if (candidateCache.has(code)) return candidateCache.get(code);
  const out = [];
  const target = products && products.get(code);
  const size = target && sizeOf(target.name);
  const want = target && kindWords(target.name, target.maker);
  if (size && want.size >= 2) {
    for (const [c, p] of products) {
      if (c === code) continue;
      const sz = sizeOf(p.name);
      if (!sz || sz.kind !== size.kind || sz.amount > size.amount) continue;
      const have = kindWords(p.name, p.maker);
      if (![...want].every((w) => have.has(w))) continue;
      const extra = [...have].filter((w) => !want.has(w));
      // At most one extra word, and never a different fat percentage or a different number.
      if (extra.length > 1 || extra.some((w) => /\d/.test(w))) continue;
      out.push({ code: c, name: p.name, size: sz.amount, extra: extra.length, sameMaker: !!target.maker && p.maker === target.maker });
    }
  }
  candidateCache.set(code, out);
  return out;
}

/**
 * Best substitute for a missing line in one store: up to 3 packages whose sizes add up
 * exactly to the missing size. Returns {parts: [{code, name, count, cost}], cost, sizeText} or null.
 */
function findSubstitute(data, item) {
  const target = products && products.get(item.code);
  const size = target && sizeOf(target.name);
  if (!size) return null;
  const cands = candidatesFor(item.code).filter((c) => data.p[c.code] !== undefined).slice(0, 25);
  if (!cands.length) return null;

  let best = null;
  const consider = (picks) => {
    if (picks.reduce((s, c) => s + c.size, 0) !== size.amount) return;
    // Group identical packages, price them for the whole quantity (deals included).
    const counts = new Map();
    for (const c of picks) counts.set(c, (counts.get(c) || 0) + item.qty);
    let cost = 0, extra = 0, same = 0;
    const parts = [];
    for (const [c, n] of counts) {
      const l = linePrice(data.p[c.code], data.d[c.code], n);
      cost += l.cost;
      extra += c.extra;
      same += c.sameMaker ? 1 : 0;
      parts.push({ code: c.code, name: c.name, count: n, cost: l.cost });
    }
    // Prefer: closest kind (fewer extra words), then the same maker, then cheaper.
    const score = [extra, -same / counts.size, cost];
    if (!best || score[0] < best.score[0] || (score[0] === best.score[0] &&
        (score[1] < best.score[1] || (score[1] === best.score[1] && score[2] < best.score[2])))) {
      best = { parts, cost, score };
    }
  };
  for (let i = 0; i < cands.length; i++) {
    consider([cands[i]]);
    for (let j = i; j < cands.length; j++) {
      consider([cands[i], cands[j]]);
      for (let k = j; k < cands.length; k++) consider([cands[i], cands[j], cands[k]]);
    }
  }
  if (!best) return null;
  return { parts: best.parts, cost: best.cost, sizeText: size.text };
}
app.findSubstitute = findSubstitute;
