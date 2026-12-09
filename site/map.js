// סל חכם – stage 4: screens, starting point (GPS / address / tap on map) and nearby stores
"use strict";

const HOME_KEY = "home.v1";
const NEAR_MAX = 10;          // how many nearby stores we compare
const NEAR_MAX_KM = 8;        // ignore stores farther than this (straight line)
const ROAD_FACTOR = 1.3;      // straight line -> rough driving distance (decided in planning)
const AREA_CENTER = [32.075, 34.795];
const AREA_BOX = { latMin: 31.98, latMax: 32.16, lonMin: 34.73, lonMax: 34.87 };
const CHAIN_COLOR = { shufersal: "#d0312d", ramilevy: "#2459c9", tivtaam: "#8a3fb8", osherad: "#d98a00", hazihinam: "#0f8a8a" };

// Shared with the next stages (prices, travel cost, ranking).
window.app = window.app || {};
app.stores = [];
app.home = loadHome();
app.near = [];

/* ---------- screens (bottom tabs) ---------- */
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => showView(t.dataset.view)));

function showView(name) {
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "view-" + name; });
  document.querySelectorAll(".tab").forEach((t) => {
    const on = t.dataset.view === name;
    t.classList.toggle("active", on);
    if (on) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
  if (name === "map") initMap();
  document.dispatchEvent(new CustomEvent("view", { detail: name }));
}
app.showView = showView;

/* ---------- distances ---------- */
function airKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
app.roadKm = (a, b) => airKm(a, b) * ROAD_FACTOR;

/* ---------- starting point ---------- */
function loadHome() {
  try {
    const h = JSON.parse(localStorage.getItem(HOME_KEY));
    return h && typeof h.lat === "number" ? h : null;
  } catch { return null; }
}

function inArea(p) {
  return p.lat >= AREA_BOX.latMin && p.lat <= AREA_BOX.latMax && p.lon >= AREA_BOX.lonMin && p.lon <= AREA_BOX.lonMax;
}

function setHome(lat, lon, label) {
  app.home = { lat, lon, label };
  localStorage.setItem(HOME_KEY, JSON.stringify(app.home));
  const status = inArea(app.home)
    ? `נקודת יציאה: ${label}`
    : `נקודת יציאה: ${label}. שימי לב: כרגע האפליקציה מכסה רק את תל אביב, רמת גן, גבעתיים, חולון ובת ים.`;
  $("whereStatus").textContent = status;
  drawHome(true);
  updateNear();
}

$("useGps").addEventListener("click", () => {
  if (!("geolocation" in navigator)) {
    $("whereStatus").textContent = "הדפדפן הזה לא יודע לזהות מיקום. אפשר לכתוב כתובת.";
    return;
  }
  const btn = $("useGps");
  btn.disabled = true;
  $("whereStatus").textContent = "מאתרת מיקום… (הטלפון ישאל אם לאפשר)";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      btn.disabled = false;
      setHome(pos.coords.latitude, pos.coords.longitude, "המיקום הנוכחי שלך");
    },
    (err) => {
      btn.disabled = false;
      $("whereStatus").textContent = err.code === 1
        ? "לא אישרת גישה למיקום, וזה בסדר. אפשר לכתוב כתובת או ללחוץ על המפה."
        : "לא הצלחתי לאתר מיקום. אפשר לכתוב כתובת או ללחוץ על המפה.";
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60 * 1000 }
  );
});

$("addrForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("addr").value.trim();
  if (!q) return;
  $("whereStatus").textContent = "מחפשת את הכתובת…";
  // OpenStreetMap's free address search, limited to our area.
  const params = new URLSearchParams({
    q, format: "json", limit: "1", countrycodes: "il", "accept-language": "he",
    viewbox: `${AREA_BOX.lonMin},${AREA_BOX.latMax},${AREA_BOX.lonMax},${AREA_BOX.latMin}`, bounded: "1",
  });
  try {
    const res = await fetch("https://nominatim.openstreetmap.org/search?" + params);
    const data = await res.json();
    if (!data.length) {
      $("whereStatus").textContent = "לא מצאתי את הכתובת באזור. נסי לכתוב רחוב, מספר ועיר.";
      return;
    }
    const label = data[0].display_name.split(",").slice(0, 3).join(",");
    setHome(+data[0].lat, +data[0].lon, label);
  } catch {
    $("whereStatus").textContent = "חיפוש הכתובת לא עבד כרגע. אפשר ללחוץ על המפה.";
  }
});

/* ---------- map ---------- */
let map = null, homeMarker = null;
const storeMarkers = new Map();

async function loadStores() {
  if (app.stores.length) return app.stores;
  const all = await fetch("data/stores.json", FRESH).then((r) => r.json());
  app.stores = all.filter((s) => typeof s.lat === "number");
  return app.stores;
}

async function initMap() {
  if (map) { setTimeout(() => map.invalidateSize(), 50); return; }
  if (!window.L) {
    $("map").textContent = "המפה לא נטענה (אין חיבור לאינטרנט?). רשימת הסניפים למטה עדיין עובדת.";
  } else {
    map = L.map("map", { zoomControl: true, attributionControl: true }).setView(AREA_CENTER, 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    map.on("click", (e) => setHome(e.latlng.lat, e.latlng.lng, "נקודה שבחרת במפה"));
  }
  await loadStores();
  if (map) {
    for (const s of app.stores) {
      const m = L.circleMarker([s.lat, s.lon], {
        radius: 6, weight: 2, color: "#fff", fillColor: CHAIN_COLOR[s.chain] || "#555", fillOpacity: 0.9,
      }).addTo(map);
      m.bindPopup(popupHtml(s));
      storeMarkers.set(s.id, m);
    }
  }
  if (app.home) {
    $("whereStatus").textContent = `נקודת יציאה: ${app.home.label}`;
    drawHome(true);
  }
  updateNear();
}

function popupHtml(s, km) {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return `<strong>${esc(s.chainName)} – ${esc(s.name)}</strong><br>${esc(s.address)}, ${esc(s.city)}` +
    (km ? `<br>כ-${km.toFixed(1)} ק"מ נסיעה` : "");
}

function drawHome(fit) {
  if (!map || !app.home) return;
  const ll = [app.home.lat, app.home.lon];
  if (!homeMarker) {
    homeMarker = L.circleMarker(ll, { radius: 9, weight: 3, color: "#fff", fillColor: "#1c1d1a", fillOpacity: 1 }).addTo(map);
    homeMarker.bindTooltip("נקודת יציאה", { direction: "top" });
  } else {
    homeMarker.setLatLng(ll);
  }
  if (fit) map.setView(ll, 14);
}

/* ---------- nearby stores ---------- */
function computeNear() {
  app.near = !app.home ? [] : app.stores
    .map((s) => ({ store: s, km: app.roadKm(app.home, s) }))
    .filter((x) => x.km / ROAD_FACTOR <= NEAR_MAX_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, NEAR_MAX);
  return app.near;
}
// Used by the results screen even if the map screen was never opened.
app.getNear = async () => { await loadStores(); return computeNear(); };
function updateNear() {
  const list = $("nearList");
  list.innerHTML = "";
  if (!app.home || !app.stores.length) {
    $("nearEmpty").hidden = !!app.home;
    $("nearCount").textContent = "";
    return;
  }
  computeNear();

  // Highlight the nearby stores on the map, fade the rest.
  const nearIds = new Set(app.near.map((x) => x.store.id));
  for (const [id, m] of storeMarkers) {
    const on = nearIds.has(id);
    m.setStyle({ radius: on ? 8 : 5, fillOpacity: on ? 0.95 : 0.35 });
    if (on) m.bringToFront();
  }
  if (map && app.near.length) {
    const pts = app.near.map((x) => [x.store.lat, x.store.lon]).concat([[app.home.lat, app.home.lon]]);
    map.fitBounds(pts, { padding: [24, 24], maxZoom: 15 });
  }

  $("nearEmpty").hidden = app.near.length > 0;
  if (!app.near.length) {
    $("nearEmpty").innerHTML = "<p><strong>אין סניפים קרובים.</strong></p><p>אין סניף של הרשתות שלנו במרחק של עד 8 ק\"מ מהנקודה שבחרת.</p>";
  }
  $("nearCount").textContent = app.near.length ? `${app.near.length} הקרובים ביותר` : "";

  for (const { store: s, km } of app.near) {
    const li = document.createElement("li");
    li.tabIndex = 0;
    li.innerHTML = `
      <span class="txt">
        <span class="name"><span class="chain-tag ${s.chain}"></span><span class="sname"></span></span>
        <span class="addr-line"></span>
      </span>
      <span class="km"><span class="kmv"></span><small>הלוך וחזור: <span class="rt"></span></small></span>`;
    li.querySelector(".chain-tag").textContent = s.chainName;
    li.querySelector(".sname").textContent = s.name;
    li.querySelector(".addr-line").textContent = `${s.address}, ${s.city}`;
    li.querySelector(".kmv").textContent = `${km.toFixed(1)} ק"מ`;
    li.querySelector(".rt").textContent = `${(km * 2).toFixed(1)} ק"מ`;
    const focus = () => {
      const m = storeMarkers.get(s.id);
      if (m && map) { map.setView([s.lat, s.lon], 16); m.setPopupContent(popupHtml(s, km)).openPopup(); }
      $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    };
    li.addEventListener("click", focus);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") focus(); });
    list.appendChild(li);
  }
  document.dispatchEvent(new CustomEvent("near-changed"));
}
