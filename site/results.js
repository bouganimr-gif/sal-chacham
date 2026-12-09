// סל חכם – stage 5: price of the shopping list in each nearby store, with deals
"use strict";

const storeData = new Map(); // store id -> Promise<{p, d}>

function loadStoreData(id) {
  if (!storeData.has(id)) {
    storeData.set(id, fetch(`data/s/${id}.json`, FRESH).then((r) => {
      if (!r.ok) throw new Error(id);
      return r.json();
    }));
  }
  return storeData.get(id);
}

/**
 * Price of one line (product x quantity) in one store.
 * Deal [minQty, total, text, end]: every full group of minQty costs `total`,
 * leftover units cost the regular price. Example: 3 for 15 and qty 4 -> 15 + 1 x regular.
 */
function linePrice(regular, deal, qty) {
  if (!deal || qty < deal[0]) return { cost: regular * qty, saved: 0, deal: null };
  const groups = Math.floor(qty / deal[0]);
  const rest = qty - groups * deal[0];
  const cost = groups * deal[1] + rest * regular;
  return { cost, saved: regular * qty - cost, deal };
}

/** The whole list in one store. */
function basketPrice(data, items) {
  let total = 0, saved = 0;
  const lines = [], missing = [];
  for (const it of items) {
    const regular = data.p[it.code];
    if (regular === undefined) { missing.push(it); continue; }
    const r = linePrice(regular, data.d[it.code], it.qty);
    total += r.cost;
    saved += r.saved;
    lines.push({ ...it, regular, ...r });
  }
  return { total, saved, lines, missing };
}
app.basketPrice = basketPrice;

/**
 * Best way to split the list between two stores.
 * For every pair: each product goes (with its whole quantity) to the store where that line is cheaper,
 * and the trip is home -> A -> B -> home. Returns the cheapest pair by real price,
 * or null if no pair buys from both stores.
 */
function bestSplit(rows, items) {
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const A = rows[i], B = rows[j];
      const toA = [], toB = [], missing = [];
      let goods = 0, saved = 0;
      for (const it of items) {
        const pa = A.data.p[it.code], pb = B.data.p[it.code];
        const la = pa === undefined ? null : linePrice(pa, A.data.d[it.code], it.qty);
        const lb = pb === undefined ? null : linePrice(pb, B.data.d[it.code], it.qty);
        if (!la && !lb) { missing.push(it); continue; }
        const useA = la && (!lb || la.cost <= lb.cost);
        const l = useA ? la : lb;
        (useA ? toA : toB).push({ ...it, regular: useA ? pa : pb, ...l });
        goods += l.cost;
        saved += l.saved;
      }
      if (!toA.length || !toB.length) continue; // not really a split
      const routeKm = app.roadKm(app.home, A.store) + app.roadKm(A.store, B.store) + app.roadKm(B.store, app.home);
      const travel = routeKm * app.costPerKm();
      const cand = { A, B, toA, toB, missing, goods, saved, routeKm, travel, real: goods + travel };
      if (!best || cand.missing.length < best.missing.length ||
          (cand.missing.length === best.missing.length && cand.real < best.real)) best = cand;
    }
  }
  return best;
}
app.bestSplit = bestSplit;
app.loadStoreData = loadStoreData;

const fmt = (n) => n.toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function renderSplit(rows, items) {
  const box = $("splitBox");
  const single = rows[0];
  const split = rows.length >= 2 ? bestSplit(rows, items) : null;
  if (!single || !split) { box.hidden = true; return; }

  const coversMore = split.missing.length < single.missing.length;
  const saving = single.real - split.real;
  const worth = coversMore || (split.missing.length === single.missing.length && saving > 0.005);
  const nameOf = (r) => `<span class="chain-tag ${r.store.chain}">${esc(r.store.chainName)}</span>${esc(r.store.name)}`;
  const listOf = (lines) => lines.map((l) =>
    `<li><span>${esc(l.name)} × ${l.qty}${l.deal ? ` <em>(מבצע)</em>` : ""}</span><span class="num">${fmt(l.cost)}</span></li>`).join("");
  const sumOf = (lines) => lines.reduce((s, l) => s + l.cost, 0);
  const byCar = app.settings.byCar;

  let headline;
  if (coversMore) {
    headline = `<strong class="yes">פיצול מאפשר לקנות את כל הרשימה</strong>
      <span>אין סניף אחד שיש בו הכול, אבל בשני הסניפים האלה יש.</span>`;
  } else if (worth) {
    headline = `<strong class="yes">כן, פיצול חוסך ${fmt(saving)} ₪</strong>
      <span>לעומת הקנייה המשתלמת בסניף אחד (${fmt(single.real)} ₪${byCar ? " כולל נסיעה" : ""}).</span>`;
  } else {
    headline = `<strong class="no">לא משתלם לפצל</strong>
      <span>הפיצול הכי טוב יוצא ${fmt(split.real)} ₪, יקר ב-${fmt(-saving)} ₪ מקנייה בסניף אחד${byCar ? ", בגלל הנסיעה הנוספת" : ""}.</span>`;
  }

  box.className = "split-box" + (worth ? " worth" : "");
  box.innerHTML = `
    <h3>כדאי לפצל בין שתי חנויות?</h3>
    <p class="split-head">${headline}</p>
    <button type="button" class="text-btn split-toggle" aria-expanded="false">${worth ? "מה לקנות בכל חנות" : "לראות את הפיצול הכי טוב"}</button>
    <div class="split-body" hidden>
      <div class="split-store">
        <div class="split-title">${nameOf(split.A)}<span class="num">${fmt(sumOf(split.toA))} ₪</span></div>
        <ul>${listOf(split.toA)}</ul>
      </div>
      <div class="split-store">
        <div class="split-title">${nameOf(split.B)}<span class="num">${fmt(sumOf(split.toB))} ₪</span></div>
        <ul>${listOf(split.toB)}</ul>
      </div>
      ${split.missing.length ? `<p class="warn">לא נמכר באף אחת משתיהן: ${split.missing.map((m) => esc(m.name)).join(", ")}</p>` : ""}
      <div class="split-total">
        ${byCar ? `<span>מסלול: בית ← ${esc(split.A.store.name)} ← ${esc(split.B.store.name)} ← בית, ${split.routeKm.toFixed(1)} ק"מ, נסיעה ${fmt(split.travel)} ₪</span>` : ""}
        <strong>סה"כ ${fmt(split.real)} ₪</strong>
      </div>
    </div>`;
  box.querySelector(".split-toggle").addEventListener("click", (e) => {
    const body = box.querySelector(".split-body");
    body.hidden = !body.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!body.hidden));
  });
  box.hidden = false;
  app.lastSplit = split;
}

const subsCount = (r) => r.missing.filter((m) => m.sub).length;

// "Instead: 1 × white cheese 500 g + 1 × white cheese 250 g = 750 g, 17.57 ₪ (not in the total)"
function subHtml(m) {
  if (!m.sub) return "";
  const parts = m.sub.parts.map((p) => `${p.count} × ${esc(p.name)}`).join(" + ");
  return `<div class="sub">💡 אפשר במקום: ${parts} (ביחד ${esc(m.sub.sizeText)}${m.qty > 1 ? ` × ${m.qty}` : ""}) – ${fmt(m.sub.cost)} ₪. <span>לא נכלל בסכום.</span></div>`;
}

function showStatus(html) {
  $("splitBox").hidden = true;
  $("results").innerHTML = "";
  $("resCount").textContent = "";
  $("resNote").textContent = "";
  $("resStatus").innerHTML = html;
  $("resStatus").hidden = false;
}

let runId = 0;
async function renderResults() {
  const my = ++runId;
  const items = basket.slice();
  if (!items.length) {
    showStatus(`<p><strong>הרשימה ריקה.</strong></p><p>הוסיפי מוצרים במסך "רשימה".</p>
      <button type="button" class="btn" data-go="list">למסך הרשימה</button>`);
    return;
  }
  const near = await app.getNear();
  if (my !== runId) return;
  if (!app.home) {
    showStatus(`<p><strong>מאיפה יוצאים?</strong></p><p>כדי לדעת אילו סניפים להשוות, בחרי נקודת יציאה.</p>
      <button type="button" class="btn primary" data-go="map">בחירת נקודת יציאה</button>`);
    return;
  }
  if (!near.length) {
    showStatus(`<p><strong>אין סניפים קרובים לנקודה שבחרת.</strong></p>
      <button type="button" class="btn" data-go="map">שינוי נקודת יציאה</button>`);
    return;
  }

  showStatus("<p>מחשבת…</p>");
  await loadProducts(); // product names are needed for substitute suggestions
  if (my !== runId) return;
  const rows = [];
  await Promise.all(near.map(async ({ store, km }) => {
    try {
      const data = await loadStoreData(store.id);
      const b = basketPrice(data, items);
      // Suggestions only: a substitute does not change the total or the ranking.
      for (const m of b.missing) m.sub = findSubstitute(data, m);
      const travel = app.travelCost(km);
      rows.push({ store, km, data, ...b, travel, real: b.total + travel });
    } catch { /* a store file that failed to load is skipped */ }
  }));
  if (my !== runId) return;

  // Complete baskets first (lowest real price first), then the ones with missing products.
  rows.sort((a, b) => (a.missing.length - b.missing.length) || (a.real - b.real));
  app.lastResults = rows;

  $("resStatus").hidden = true;
  const units = items.reduce((s, b) => s + b.qty, 0);
  $("resCount").textContent = `${items.length} מוצרים · ${rows.length} סניפים`;
  const s = app.settings;
  $("resNote").textContent = `נקודת יציאה: ${app.home.label}. סה"כ ${units} יחידות ברשימה. ` +
    (s.byCar
      ? `המחיר האמיתי = סל + נסיעה הלוך וחזור (${app.travelText()}).`
      : "בלי עלות נסיעה: ההשוואה לפי מחיר הסל בלבד.");

  renderSplit(rows, items);
  const cheapestFull = rows.find((r) => !r.missing.length);
  const ol = $("results");
  ol.innerHTML = "";
  rows.forEach((r, i) => {
    const li = document.createElement("li");
    li.className = "res" + (r === cheapestFull ? " best" : "") + (r.missing.length ? " partial" : "");
    const diff = cheapestFull && r !== cheapestFull && !r.missing.length ? r.real - cheapestFull.real : 0;
    const sumHtml = s.byCar
      ? `${fmt(r.real)} ₪<small class="split">סל ${fmt(r.total)} + נסיעה ${fmt(r.travel)}</small>`
      : `${fmt(r.total)} ₪`;
    li.innerHTML = `
      <button type="button" class="res-head" aria-expanded="false">
        <span class="rank">${i + 1}</span>
        <span class="txt">
          <span class="name"><span class="chain-tag ${r.store.chain}">${esc(r.store.chainName)}</span>${esc(r.store.name)}</span>
          <span class="addr-line">${esc(r.store.address)} · ${r.km.toFixed(1)} ק"מ</span>
          ${r.missing.length ? `<span class="warn">${r.missing.length === 1 ? "חסר מוצר אחד – המחיר בלעדיו" : `חסרים ${r.missing.length} מוצרים – המחיר בלעדיהם`}${subsCount(r) ? ` · ${subsCount(r) === 1 ? "יש הצעה לתחליף" : `יש ${subsCount(r)} הצעות לתחליף`}` : ""}</span>` : ""}
          ${r === cheapestFull ? `<span class="good">${s.byCar ? "הכי משתלם, כולל נסיעה" : "הסל הכי זול"}</span>` : ""}
          ${diff > 0.005 ? `<span class="more">+${fmt(diff)} ₪ לעומת המשתלם</span>` : ""}
        </span>
        <span class="sum">${sumHtml}${r.saved > 0.005 ? `<small>חסכון במבצעים ${fmt(r.saved)} ₪</small>` : ""}</span>
      </button>
      <div class="res-body" hidden>
        <table>
          <thead><tr><th>מוצר</th><th>כמות</th><th>מחיר</th></tr></thead>
          <tbody>
            ${r.lines.map((l) => `<tr>
              <td>${esc(l.name)}${l.deal ? `<div class="deal">מבצע: ${esc(l.deal[2])}</div>` : ""}</td>
              <td class="num">${l.qty} × ${fmt(l.regular)}</td>
              <td class="num">${fmt(l.cost)}${l.saved > 0.005 ? `<div class="deal">−${fmt(l.saved)}</div>` : ""}</td>
            </tr>`).join("")}
            ${r.missing.map((m) => `<tr class="missing"><td>${esc(m.name)}${subHtml(m)}</td><td class="num">${m.qty}</td><td>לא במחירון של הסניף</td></tr>`).join("")}
            ${s.byCar ? `<tr class="travel"><td>נסיעה הלוך וחזור</td><td class="num">${(2 * r.km).toFixed(1)} ק"מ</td><td class="num">${fmt(r.travel)}</td></tr>` : ""}
          </tbody>
        </table>
      </div>`;
    const head = li.querySelector(".res-head");
    head.addEventListener("click", () => {
      const body = li.querySelector(".res-body");
      body.hidden = !body.hidden;
      head.setAttribute("aria-expanded", String(!body.hidden));
    });
    ol.appendChild(li);
  });
}

// Buttons inside the status box that jump to another screen.
$("resStatus").addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) app.showView(go.dataset.go);
});

document.addEventListener("view", (e) => { if (e.detail === "results") renderResults(); });
