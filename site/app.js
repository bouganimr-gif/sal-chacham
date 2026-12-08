// סל חכם – stage 3: shopping list (search, add, quantities, saved on the device)
"use strict";

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "basket.v1";
const MAX_HITS = 25;

/* ---------- saved list ---------- */
// basket: [{ code, name, qty }]
let basket = loadBasket();

function loadBasket() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(v) ? v.filter((x) => x && x.code && x.qty > 0) : [];
  } catch {
    return [];
  }
}
function saveBasket() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(basket));
}

/* ---------- product catalogue (loaded once) ---------- */
// products: Map code -> { name, stores, norm }
let products = null;
let loading = null;

function normalize(s) {
  return s
    .replace(/[֑-ׇ]/g, "")          // Hebrew vowel marks
    .replace(/["'`׳״\-–.,*/\\()]/g, " ")      // punctuation, geresh, gershayim
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function loadProducts() {
  if (!loading) {
    loading = Promise.all([
      fetch("data/products.json").then((r) => r.json()),
      fetch("data/meta.json").then((r) => r.json()).catch(() => null),
    ]).then(([raw, meta]) => {
      products = new Map();
      for (const [code, v] of Object.entries(raw)) {
        const [name, stores] = Array.isArray(v) ? v : [v, 0];
        products.set(code, { name, stores, norm: normalize(name) });
      }
      if (meta) $("dataInfo").textContent = `שופרסל · רמי לוי · טיב טעם · מחירים מ-${formatDate(meta.built)}`;
    });
  }
  return loading;
}

function formatDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? `${+m[3]}.${+m[2]}` : s;
}

/* ---------- search ---------- */
function search(text) {
  const t = normalize(text);
  if (!t) return [];
  const digits = t.replace(/\s/g, "");
  if (/^\d{7,14}$/.test(digits)) {
    const code = digits.replace(/^0+/, "");
    const p = products.get(code);
    return p ? [[code, p]] : [];
  }
  if (t.length < 2) return [];
  const words = t.split(" ");
  const hits = [];
  for (const [code, p] of products) {
    if (words.every((w) => p.norm.includes(w))) hits.push([code, p]);
  }
  // Products whose name starts with the search come first, then the most widely sold.
  hits.sort((a, b) =>
    (b[1].norm.startsWith(words[0]) - a[1].norm.startsWith(words[0])) ||
    (b[1].stores - a[1].stores)
  );
  return hits.slice(0, MAX_HITS);
}

let searchTimer = 0;
$("q").addEventListener("input", () => {
  $("clearQ").hidden = !$("q").value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
$("q").addEventListener("focus", () => { loadProducts(); });
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const first = $("hits").querySelector(".hit");
    if (first) first.click();
  } else if (e.key === "Escape") {
    clearSearch();
  }
});
$("clearQ").addEventListener("click", () => { clearSearch(); $("q").focus(); });

function clearSearch() {
  $("q").value = "";
  $("clearQ").hidden = true;
  $("hits").hidden = true;
  $("hint").textContent = "";
}

async function runSearch() {
  const text = $("q").value;
  if (!products) {
    $("hint").textContent = "טוען את רשימת המוצרים…";
    await loadProducts();
    if (text !== $("q").value) return;
  }
  const hits = search(text);
  const ul = $("hits");
  ul.innerHTML = "";
  if (!normalize(text)) { ul.hidden = true; $("hint").textContent = ""; return; }
  if (!hits.length) {
    ul.hidden = true;
    $("hint").textContent = /^\d+$/.test(text.trim())
      ? "הברקוד לא נמצא באף סניף באזור."
      : "לא נמצא מוצר כזה. נסי מילה אחרת או קצרה יותר.";
    return;
  }
  $("hint").textContent = hits.length === MAX_HITS ? "מוצגות התוצאות הנפוצות. אפשר להוסיף מילה כדי לדייק." : "";
  const inList = new Set(basket.map((b) => b.code));
  for (const [code, p] of hits) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hit" + (inList.has(code) ? " in-list" : "");
    btn.innerHTML = `<span class="txt"><span class="name"></span><span class="meta"></span></span><span class="add" aria-hidden="true"></span>`;
    btn.querySelector(".name").textContent = p.name;
    btn.querySelector(".meta").textContent = `ברקוד ${code} · נמכר ב-${p.stores} סניפים`;
    btn.querySelector(".add").textContent = inList.has(code) ? "✓" : "+";
    btn.setAttribute("aria-label", `הוספת ${p.name} לרשימה`);
    btn.addEventListener("click", () => addItem(code, p.name));
    li.appendChild(btn);
    ul.appendChild(li);
  }
  ul.hidden = false;
}

/* ---------- list actions ---------- */
function addItem(code, name) {
  const existing = basket.find((b) => b.code === code);
  if (existing) existing.qty += 1;
  else basket.push({ code, name, qty: 1 });
  saveBasket();
  render();
  clearSearch();
  showToast(existing ? `${name}: כמות ${existing.qty}` : `נוסף לרשימה: ${name}`);
  $("q").focus();
}

function changeQty(code, delta) {
  const item = basket.find((b) => b.code === code);
  if (!item) return;
  item.qty = Math.min(99, item.qty + delta);
  if (item.qty <= 0) return removeItem(code);
  saveBasket();
  render();
}

function removeItem(code) {
  const idx = basket.findIndex((b) => b.code === code);
  if (idx < 0) return;
  const [removed] = basket.splice(idx, 1);
  saveBasket();
  render();
  showToast(`הוסר: ${removed.name}`, () => {
    basket.splice(Math.min(idx, basket.length), 0, removed);
    saveBasket();
    render();
  });
}

$("clearAll").addEventListener("click", () => {
  if (!basket.length) return;
  const before = basket.slice();
  basket = [];
  saveBasket();
  render();
  showToast("הרשימה נוקתה", () => { basket = before; saveBasket(); render(); });
});

/* ---------- drawing the list ---------- */
function render() {
  const ul = $("basket");
  ul.innerHTML = "";
  for (const item of basket) {
    const li = document.createElement("li");
    li.className = "item";
    li.innerHTML = `
      <span class="txt"><span class="name"></span><span class="code"></span></span>
      <span class="qty">
        <button type="button" data-d="1" aria-label="עוד אחד">+</button>
        <output aria-live="polite"></output>
        <button type="button" data-d="-1" aria-label="אחד פחות">−</button>
      </span>
      <button type="button" class="remove" aria-label="הסרה מהרשימה">✕</button>`;
    li.querySelector(".name").textContent = item.name;
    li.querySelector(".code").textContent = item.code;
    li.querySelector("output").textContent = item.qty;
    li.querySelectorAll(".qty button").forEach((b) =>
      b.addEventListener("click", () => changeQty(item.code, +b.dataset.d)));
    li.querySelector(".remove").addEventListener("click", () => removeItem(item.code));
    ul.appendChild(li);
  }
  const units = basket.reduce((s, b) => s + b.qty, 0);
  $("count").textContent = basket.length ? `${basket.length} מוצרים · ${units} יחידות` : "";
  $("empty").hidden = basket.length > 0;
  $("clearAll").hidden = basket.length === 0;
}

/* ---------- small notice with "undo" ---------- */
let toastTimer = 0;
function showToast(text, undo) {
  const t = $("toast");
  t.innerHTML = "<span></span>";
  t.firstChild.textContent = text;
  if (undo) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "ביטול";
    b.addEventListener("click", () => { undo(); t.hidden = true; });
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 5000 : 2200);
}

render();
loadProducts();
