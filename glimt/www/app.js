// Glimt – startsidan och popupfönstren.
// Ren JavaScript utan ramverk. Varje del ritas om bara när dess innehåll ändrats.

const UPDATE_MS = 2000;
let D = null;             // senaste svaret från api/dashboard
let openSheet = null;     // { type, id } för öppen popup
let holdSheetUntil = 0;   // rita inte om popupen medan någon drar i ett reglage
const confirmUntil = {};  // "tryck igen för att bekräfta"

// --- Hjälpfunktioner -------------------------------------------------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (name, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`;
const st = (id) => (id && D?.states[id]) || null;
const domainOf = (id) => id.split(".")[0];
const isOn = (id) => ["on", "open", "unlocked", "home"].includes(st(id)?.s);

function nf(v, dec = 1) {
  return Number(v).toLocaleString("sv-SE", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function num(id) {
  const v = parseFloat(st(id)?.s);
  return Number.isFinite(v) ? v : null;
}
function name(id) {
  return st(id)?.a.friendly_name || id;
}
const WORDS = {
  on: "På", off: "Av", open: "Öppen", closed: "Stängd", opening: "Öppnas", closing: "Stängs",
  locked: "Låst", unlocked: "Olåst", locking: "Låser", unlocking: "Låser upp", home: "Hemma", not_home: "Borta",
  unavailable: "Ej tillgänglig", unknown: "–", charging: "Laddar", heating: "Värmer", idle: "Vilar",
};
const DECIMALS = { "°C": 1, "°F": 1, kW: 2, W: 0, "%": 0, km: 0, Hz: 0, kWh: 1, "SEK/kWh": 2, "kr/kWh": 2, "öre/kWh": 0, DM: 0 };
function valText(id) {
  const s = st(id);
  if (!s) return "–";
  const unit = s.a.unit_of_measurement || "";
  const n = parseFloat(s.s);
  if (Number.isFinite(n) && /^-?[\d.]+$/.test(s.s)) {
    const dec = DECIMALS[unit] ?? (Number.isInteger(n) ? 0 : 1);
    const u = unit === "°C" ? "°" : unit === "SEK/kWh" ? " kr/kWh" : unit ? " " + unit : "";
    return nf(n, dec).replace("-", "−") + u;
  }
  return WORDS[s.s] ?? s.s;
}
const temp = (v) => (v == null ? "–" : nf(v, 1).replace("-", "−") + "°");
const hhmm = (t) => new Date(t).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });

function setHTML(el, html) {
  if (el._html !== html) { el._html = html; el.innerHTML = html; }
}

// --- Rum -------------------------------------------------------------
const ROOM_ICONS = [
  [/kök|kok|kitchen/i, "kitchen"], [/vardag|allrum|living|tv/i, "sofa"], [/hall|entr|farstu/i, "door"],
  [/kontor|arbets|office/i, "desk"], [/garage|carport/i, "garage"], [/ute|trädgård|altan|uteplats|garden|balkong/i, "tree"],
  [/sov|bed/i, "bed"], [/bad|wc|toa|dusch|bath/i, "bath"], [/tvätt|laundry/i, "laundry"], [/barn|kids/i, "kids"],
  [/matsal|dining/i, "dining"], [/trapp|stairs/i, "stairs"],
];
const roomIcon = (n) => (ROOM_ICONS.find(([re]) => re.test(n)) || [, "home"])[1];

// Ett rum (från servern): { id, name, temp, humidity, air, lights: [...] }
const roomLights = (room) => room.lights.filter(st);
const litCount = (ids) => ids.filter((e) => st(e)?.s === "on").length;
const lampText = (n) => `${n} ${n === 1 ? "lampa tänd" : "lampor tända"}`;

function roomInfo(room) {
  const lights = roomLights(room), lit = litCount(lights);
  const parts = [];
  if (lights.length) parts.push(lit ? lampText(lit) : "Släckt");
  if (num(room.temp) != null) parts.push(temp(num(room.temp)));
  return { lights, lit, sub: parts.join(" · ") };
}

function pill({ act, id = "", ic, title, sub = "", lit = false }) {
  return `<button class="card pill${lit ? " lit" : ""}" data-act="${act}" data-id="${esc(id)}">
    <span class="ic">${icon(ic)}</span>
    <span class="tx"><span class="nm">${esc(title)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</span>
  </button>`;
}
const allLights = () => [...new Set(D.rooms.flatMap(roomLights))];

// --- Startsidan ------------------------------------------------------
function greeting(h) {
  return h < 5 ? "God natt" : h < 10 ? "God morgon" : h < 17 ? "Hej" : h < 23 ? "God kväll" : "God natt";
}

const WX = {
  sunny: ["sunny", "wx-sun"], "clear-night": ["night", "wx-night"], partlycloudy: ["partly", "wx-sun"],
  cloudy: ["cloudy", "wx-cloud"], rainy: ["rainy", "wx-rain"], pouring: ["pouring", "wx-rain"], snowy: ["snowy", "wx-cloud"],
  "snowy-rainy": ["sleet", "wx-rain"], fog: ["fog", "wx-cloud"], windy: ["windy", "wx-cloud"], "windy-variant": ["windy", "wx-cloud"],
  lightning: ["lightning", "wx-rain"], "lightning-rainy": ["lightning", "wx-rain"], hail: ["hail", "wx-cloud"], exceptional: ["alert", "wx-sun"],
};

function renderClock() {
  const now = new Date();
  $("clock").textContent = hhmm(now);
  $("greeting").textContent = greeting(now.getHours());
  if (!D) return;
  const date = now.toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });
  const out = D.settings.outdoor_temp ? num(D.settings.outdoor_temp) : null;
  $("date").textContent = date[0].toUpperCase() + date.slice(1) + (out != null ? ` · ${temp(out)} ute` : "");
}

function renderHeader() {
  const S = D.settings;
  const wx = st(S.weather);
  let cond = wx?.s;
  if (cond === "partlycloudy" && st("sun.sun")?.s === "below_horizon") cond = "nightPartly";
  const [ic, cls] = cond === "nightPartly" ? ["nightPartly", "wx-night"] : WX[cond] || [null];
  setHTML($("weather"), ic ? `<span title="${esc(cond)}">${icon(ic, cls)}</span>` : "");

  const chips = [];
  const chip = (ic, text, cls = "", act = "") => chips.push(act
    ? `<button class="chip" data-act="${act}">${icon(ic, "i " + cls)}${esc(text)}</button>`
    : `<span class="chip">${icon(ic, "i " + cls)}${esc(text)}</span>`);
  if (st(S.indoor_temp)) chip("home", "Inne " + temp(num(S.indoor_temp)), "c-warm");
  if (priceNow()) chip("flash", priceNow(), "c-lit", "price");
  const persons = Object.keys(D.states).filter((e) => domainOf(e) === "person");
  if (persons.length) chip("people", `${persons.filter((p) => st(p).s === "home").length} hemma`, "c-ok", "people");
  const rise = st("sun.sun")?.a.next_rising;
  if (rise) chip("sunrise", hhmm(rise), "c-warm");
  for (const id of S.chips) {
    const s = st(id);
    if (!s || ["unknown", "unavailable", ""].includes(s.s)) continue;
    const n = name(id), v = valText(id);
    const text = v.toLowerCase().includes(n.toLowerCase()) ? v : `${n} · ${v}`;
    chip(/post|mail|brev/i.test(id + n) ? "mail" : /kärl|karl|sop|avfall|trash|waste/i.test(id + n) ? "trash" : "info", text, "c-cold");
  }
  setHTML($("chips"), chips.join(""));
}

function sparkline(o) {
  const pts = o.points;
  if (!pts || pts.length < 2) return "";
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  const pad = Math.max(1, (hi - lo) * 0.25); lo -= pad; hi += pad;
  const x = (t) => ((t - t0) / (t1 - t0 || 1)) * 1000;
  const y = (v) => 100 - ((v - lo) / (hi - lo)) * 100;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const zero = lo < 0 && hi > 0 ? `<line class="zero" x1="0" x2="1000" y1="${y(0)}" y2="${y(0)}"/>` : "";
  return `<svg class="spark" viewBox="0 0 1000 100" preserveAspectRatio="none">${zero}
    <path class="ar" d="${line}L1000,100L0,100Z"/><path class="ln" d="${line}"/></svg>`;
}

function renderOutdoor() {
  const S = D.settings, v = num(S.outdoor_temp), o = D.outdoor;
  if (!st(S.outdoor_temp)) return setHTML($("outdoor"), "");
  const mm = o && o.max != null ? `<div class="minmax">
      <span class="mx">▲ Max</span><span class="mx">${temp(o.max)}</span><span class="mx">kl ${hhmm(o.max_at)}</span>
      <span class="mn">▼ Min</span><span class="mn">${temp(o.min)}</span><span class="mn">kl ${hhmm(o.min_at)}</span></div>` : "";
  setHTML($("outdoor"), `<div class="card outdoor">
    <div class="outdoor-row">
      <div class="big"><span class="lbl">UTE</span><span class="val">${v == null ? "–" : nf(v, 1).replace("-", "−")}</span><span class="unit">°C</span></div>
      ${mm}
    </div>${o ? sparkline(o) : ""}</div>`);
}

function renderRooms() {
  setHTML($("rooms-title"), D.rooms.length ? `${icon("sofaRoom")} Rum` : "");
  setHTML($("rooms"), D.rooms.map((room) => {
    const r = roomInfo(room);
    return pill({ act: "room", id: room.id, ic: roomIcon(room.name), title: room.name, sub: r.sub, lit: r.lit > 0 });
  }).join(""));

  const lights = allLights(), lit = lights.filter((e) => st(e)?.s === "on");
  setHTML($("lights-title"), lights.length ? `${icon("bulbGroup")} Lampor` : "");
  setHTML($("lights"), !lights.length ? "" : [
    pill({ act: "all-off", ic: "bulbOff", title: "Släck allt", lit: lit.length > 0 }),
    pill({ act: "all-on", ic: "bulbOn", title: "Tänd allt" }),
    pill({ act: "lights", ic: "bulbGroup", title: "Alla lampor",
      sub: lit.length ? lampText(lit.length) : "Alla släckta", lit: lit.length > 0 }),
  ].join(""));
}

// Elpris: hitta billigaste två timmarna framåt (fungerar med tim- och kvartspriser)
// Priser: från Tibber (tibber.get_prices) om det är valt, annars från elpris-sensorns attribut
function pricePoints(id) {
  if (D.prices?.length) return D.prices.map(([start, end, v]) => ({ start, end, v }));
  const a = st(id)?.a || {};
  const raw = [...(a.raw_today || []), ...(a.tomorrow_valid !== false ? a.raw_tomorrow || [] : [])];
  return raw.map((p) => ({ start: new Date(p.start).getTime(), end: new Date(p.end).getTime(), v: Number(p.value) }))
    .filter((p) => Number.isFinite(p.v) && p.start < p.end);
}
const kr = (v) => `${nf(v, 2).replace("-", "−")} kr/kWh`;
const hh = (t) => String(new Date(t).getHours()).padStart(2, "0");
// Pris just nu: från Tibber om det är valt (samma som i diagrammet), annars från sensorn
function priceNow(pts = pricePoints(D.settings.price)) {
  const p = pts.find((x) => x.start <= Date.now() && Date.now() < x.end);
  if (p && D.prices?.length) return kr(p.v);
  if (st(D.settings.price)) return valText(D.settings.price);
  return p ? kr(p.v) : "";
}

function cheapestWindow(points, hours = 2) {
  const now = Date.now(), future = points.filter((p) => p.end > now);
  if (!future.length) return null;
  const per = Math.max(1, Math.round((hours * 3600e3) / (future[0].end - future[0].start)));
  let best = null;
  for (let i = 0; i + per <= future.length; i++) {
    const w = future.slice(i, i + per), avg = w.reduce((s, p) => s + p.v, 0) / per;
    if (!best || avg < best.avg) best = { avg, start: w[0].start, end: w[per - 1].end };
  }
  return best;
}
function windowText(w) {
  if (!w) return "";
  const h = (t) => String(new Date(t).getHours()).padStart(2, "0");
  const tomorrow = new Date(w.start).getDate() !== new Date().getDate();
  return `billigast ${h(w.start)}–${h(w.end)}${tomorrow ? " imorgon" : ""}`;
}

function renderHouse() {
  const S = D.settings, cards = [];
  if (S.pump_entities.some(st)) {
    const sub = S.pump_entities.filter(st).slice(0, 4).map(valText).join(" · ");
    cards.push(pill({ act: "pump", ic: "pump", title: S.pump_name || "Värmepump", sub }));
  }
  const carIds = [S.car_battery, S.car_range, S.car_charging, S.car_lock];
  if (carIds.some(st)) {
    const parts = [];
    if (st(S.car_battery)) parts.push(valText(S.car_battery));
    if (st(S.car_range)) parts.push(valText(S.car_range));
    if (st(S.car_charging)) parts.push(valText(S.car_charging));
    if (st(S.car_lock)) parts.push(valText(S.car_lock));
    cards.push(pill({ act: "car", ic: "car", title: S.car_name || "Bil", sub: parts.join(" · "), lit: st(S.car_lock)?.s === "unlocked" }));
  }
  if (st(S.power) || st(S.solar)) {
    const parts = [];
    if (st(S.power)) parts.push("Förbrukning " + valText(S.power));
    if (st(S.solar)) parts.push("Sol " + valText(S.solar));
    cards.push(pill({ act: "", ic: "solar", title: "El & sol", sub: parts.join(" · ") }));
  }
  const pts = pricePoints(S.price);
  if (st(S.price) || pts.length) {
    cards.push(pill({ act: "price", ic: "flash", title: "Elpris", sub: [priceNow(pts), windowText(cheapestWindow(pts))].filter(Boolean).join(" · ") }));
  }
  setHTML($("house-title"), cards.length ? `${icon("home")} Hus & bil` : "");
  setHTML($("house"), cards.join(""));

  const b = st(S.brief);
  const text = b && (b.a.text || b.a.content || b.a.summary || b.a.message || (["unknown", "unavailable"].includes(b.s) ? "" : b.s));
  setHTML($("brief-wrap"), text ? `<h2 class="section-title">${icon("sparkles")} Dagsbrief</h2><div class="card brief">${esc(text)}</div>` : "");
}

// --- Popupfönster ----------------------------------------------------
// Byggstenar i samma stil som den gamla hemskärmen:
//   head()  rubrik i en rundad list med ikon, och stängknapp
//   vchip() litet värde med ikon, i en centrerad rad
//   irow()  rad med rund ikon, rubrik och en detaljrad
function head(ic, title) {
  return `<div class="sh-head"><div class="sh-title"><span class="ric">${icon(ic)}</span><h3>${esc(title)}</h3></div>
    <button class="x" data-act="close" aria-label="Stäng">${icon("close")}</button></div>`;
}
const vchip = (ic, text, cls = "") => `<span class="vchip">${icon(ic, "i " + cls)}${esc(text)}</span>`;
const vchips = (list) => (list.length ? `<div class="vchips">${list.join("")}</div>` : "");
function irow({ ic, title, sub = "", cls = "", icCls = "", right = "", below = "", act = "", href = "" }) {
  const inner = `<span class="ric ${icCls}">${ic.startsWith("<") ? ic : icon(ic)}</span>
    <span class="tx"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</span>${right}`;
  if (href) return `<a class="irow link ${cls}" href="${esc(href)}" target="_top">${inner}</a>`;
  return `<div class="irow ${cls}"${act ? ` data-act="${act}" role="button"` : ""}><div class="irow-top">${inner}</div>${below}</div>`;
}

// Ikon och färg för ett värde, utifrån typ och enhet
const VALUE_ICONS = {
  temperature: ["thermo", "c-cold"], humidity: ["humidity", "c-cold"], carbon_dioxide: ["co2", "c-ok"],
  aqi: ["co2", "c-ok"], pm25: ["co2", "c-ok"], pm10: ["co2", "c-ok"], volatile_organic_compounds: ["co2", "c-ok"],
  frequency: ["wave", "c-cold"], power: ["flash", "c-lit"], energy: ["flash", "c-lit"], battery: ["battery", "c-ok"],
  distance: ["road", "c-cold"], volume_flow_rate: ["airflow", "c-ok"],
};
const UNIT_ICONS = { DM: ["bell", "c-purple"], "m³/h": ["airflow", "c-ok"], Hz: ["wave", "c-cold"], COP: ["chartLine", "c-ok"] };
function valueIcon(id) {
  const a = st(id)?.a || {};
  return VALUE_ICONS[a.device_class] || UNIT_ICONS[a.unit_of_measurement] || (/cop/i.test(id) ? UNIT_ICONS.COP : null)
    || (/läge|mode|drift/i.test(id + a.friendly_name) ? ["fire", "c-warm"] : ["info", "c-muted"]);
}
const valueChip = (id) => { const [ic, cls] = valueIcon(id); return vchip(ic, valText(id), cls); };

function lightRow(id) {
  const s = st(id), on = s.s === "on";
  const dim = (s.a.supported_color_modes || []).some((m) => m !== "onoff");
  const pct = on && s.a.brightness ? Math.round((s.a.brightness / 255) * 100) : 0;
  return irow({
    ic: on ? "bulbOn" : "bulb", icCls: on ? "on" : "", title: name(id), sub: on ? (dim ? `På · ${pct} %` : "På") : "Av",
    cls: on ? "lit" : "",
    right: `<button class="sw" data-act="toggle" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${esc(name(id))}"></button>`,
    below: dim && on ? `<input type="range" min="1" max="100" value="${pct}" data-bright="${esc(id)}" aria-label="Ljusstyrka">` : "",
  });
}
function valueRow(id) {
  const [ic, cls] = valueIcon(id);
  return irow({ ic, icCls: cls, title: name(id), sub: valText(id) });
}

function roomSheet(room) {
  const lights = roomLights(room);
  return head(roomIcon(room.name), room.name)
    + vchips([room.temp, room.humidity, room.air].filter(st).map(valueChip))
    + (lights.length ? `<div class="rows">${lights.map(lightRow).join("")}</div>
      <div class="actions"><button class="btn" data-act="room-off" data-id="${esc(room.id)}">${icon("bulbOff")} Släck rummet</button>
        <button class="btn" data-act="room-on" data-id="${esc(room.id)}">${icon("bulbOn")} Tänd rummet</button></div>` : "");
}

function lightsSheet() {
  return head("bulbGroup", "Alla lampor") + D.rooms.filter((r) => roomLights(r).length)
    .map((r) => `<div class="group-title">${esc(r.name)}</div><div class="rows">${roomLights(r).map(lightRow).join("")}</div>`).join("");
}

// Hemma: alla personer, med bild och sedan när de är hemma eller borta
function when(t) {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? `kl ${hhmm(d)}` : `${d.getDate()}/${d.getMonth() + 1} kl ${hhmm(d)}`;
}
function avatar(id) {
  const pic = st(id).a.entity_picture;
  if (pic && /^(\/|https?:)/.test(pic)) return `<img src="${esc(pic)}" alt="">`;
  return `<span class="initial">${esc((name(id)[0] || "?").toUpperCase())}</span>`;
}
function peopleSheet() {
  const persons = Object.keys(D.states).filter((e) => domainOf(e) === "person");
  return head("people", "Hemma") + `<div class="rows">${persons.map((p) => {
    const s = st(p), t = when(s.t);
    const sub = s.s === "home" ? `Hemma sedan ${t}` : s.s === "not_home" ? `Lämnade ${t}`
      : ["unknown", "unavailable"].includes(s.s) ? "Okänt var" : `${s.s} sedan ${t}`;
    return irow({ ic: avatar(p), icCls: "avatar" + (s.s === "home" ? " home" : ""), title: name(p), sub });
  }).join("")}</div>`;
}

function carSheet() {
  const S = D.settings, lock = st(S.car_lock), locked = lock?.s === "locked";
  const confirming = confirmUntil.unlock > Date.now();
  const actions = [];
  if (st(S.car_climate)) actions.push(`<button class="btn primary" data-act="climate">${icon("climate")} Starta klimat</button>`);
  if (lock) actions.push(locked
    ? `<button class="btn${confirming ? " warn" : ""}" data-act="unlock">${icon("unlock")} ${confirming ? "Tryck igen för att låsa upp" : "Lås upp"}</button>`
    : `<button class="btn primary" data-act="lock">${icon("lock")} Lås</button>`);
  const rows = [];
  if (lock) rows.push(irow({ ic: locked ? "lock" : "unlock", icCls: locked ? "c-ok" : "c-warm", title: locked ? "Låst" : valText(S.car_lock), sub: name(S.car_lock) }));
  rows.push(...S.car_entities.filter(st).map(valueRow));
  return head("car", S.car_name || "Bil")
    + vchips([S.car_battery, S.car_range, S.car_charging].filter(st).map(valueChip))
    + `<div class="rows">${rows.join("")}</div><div class="actions">${actions.join("")}</div>`;
}

function pumpSheet() {
  const S = D.settings, ids = S.pump_entities.filter(st);
  // De sex första som små värden överst, resten som rader
  return head("pump", S.pump_name || "Värmepump") + vchips(ids.slice(0, 6).map(valueChip))
    + `<div class="rows">${ids.slice(6).map(valueRow).join("")}
      ${D.pump_link ? irow({ ic: "chartLine", title: "Fler detaljer", sub: "Öppnar NibePilot", href: D.pump_link, right: icon("openNew", "i c-muted") }) : ""}</div>`;
}

// Prisdiagram: staplar för i dag och i morgon, färgade efter dygnets snitt.
// Tryck eller dra i diagrammet för att se priset för en viss tid.
let pricePts = [];

function priceInfo(i) {
  const p = pricePts[i];
  if (!p) return "";
  const now = p.start <= Date.now() && Date.now() < p.end;
  const day = new Date(p.start).toDateString() === new Date().toDateString() ? "" : "imorgon ";
  return `${now ? "Nu · " : ""}${day}kl ${hhmm(p.start)}–${hhmm(p.end)} · ${kr(p.v)}`;
}

function priceChart(pts) {
  const now = Date.now(), n = pts.length, bw = 1000 / n;
  const lo = Math.min(0, ...pts.map((p) => p.v)), hi = Math.max(0.01, ...pts.map((p) => p.v));
  const y = (v) => 135 - ((v - lo) / (hi - lo)) * 125;
  // Snitt per dygn, så att "billigt" och "dyrt" jämförs inom samma dag
  const avg = {};
  for (const p of pts) {
    const d = new Date(p.start).toDateString();
    (avg[d] ||= []).push(p.v);
  }
  for (const d in avg) avg[d] = avg[d].reduce((a, b) => a + b, 0) / avg[d].length;
  let nowIdx = -1, tomorrowIdx = -1;
  const bars = pts.map((p, i) => {
    const a = avg[new Date(p.start).toDateString()];
    let cls = p.v < a * 0.85 ? "cheap" : p.v > a * 1.15 ? "dear" : "mid";
    if (p.end <= now) cls += " past";
    if (p.start <= now && now < p.end) { cls = "now"; nowIdx = i; }
    if (tomorrowIdx < 0 && new Date(p.start).toDateString() !== new Date().toDateString()) tomorrowIdx = i;
    const top = Math.min(y(p.v), y(0)), h = Math.max(1, Math.abs(y(p.v) - y(0)));
    return `<rect class="b ${cls}" data-i="${i}" x="${(i * bw + bw * 0.12).toFixed(1)}" y="${top.toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5"/>`;
  }).join("");
  const divider = tomorrowIdx > 0 ? `<line class="day" x1="${tomorrowIdx * bw}" x2="${tomorrowIdx * bw}" y1="0" y2="140"/>` : "";
  const pct = (i) => ((i / n) * 100).toFixed(2);
  const labels = pts.map((p, i) => [p, i]).filter(([p]) => new Date(p.start).getMinutes() === 0 && new Date(p.start).getHours() % 6 === 0)
    .map(([p, i]) => `<span style="left:${pct(i)}%">${hh(p.start)}</span>`).join("");
  const days = `<span style="left:0">Idag</span>${tomorrowIdx > 0 ? `<span style="left:${pct(tomorrowIdx)}%">Imorgon</span>` : ""}`;
  return `<div class="pchart">
    <div class="pinfo" id="pinfo" data-now="${nowIdx}">${esc(priceInfo(nowIdx))}</div>
    <div class="bar-labels days">${days}</div>
    <svg class="bars" viewBox="0 0 1000 140" preserveAspectRatio="none" data-pchart>${divider}${bars}</svg>
    <div class="bar-labels">${labels}</div>
    <div class="plegend"><i class="cheap"></i>Billigt <i class="mid"></i>Normalt <i class="dear"></i>Dyrt
      <span>jämfört med dygnets snitt</span></div></div>`;
}

function priceSheet() {
  const S = D.settings, pts = pricePoints(S.price), w = cheapestWindow(pts);
  pricePts = pts;
  if (!pts.length) return head("flash", "Elpris") + vchips([vchip("flash", "Nu " + (priceNow(pts) || "–"), "c-lit")]) + `
    <p class="muted">Inga priser att visa än.${S.price_tibber ? " Kontrollera att Tibber-integrationen fungerar." : ""}</p>`;
  const today = pts.filter((p) => new Date(p.start).toDateString() === new Date().toDateString());
  const lo = today.length ? today.reduce((a, b) => (b.v < a.v ? b : a)) : null;
  const hi = today.length ? today.reduce((a, b) => (b.v > a.v ? b : a)) : null;
  return head("flash", "Elpris") + vchips([
    vchip("flash", "Nu " + (priceNow(pts) || "–"), "c-lit"),
    lo ? vchip("arrowDown", `${kr(lo.v)} kl ${hh(lo.start)}`, "c-ok") : "",
    hi ? vchip("arrowUp", `${kr(hi.v)} kl ${hh(hi.start)}`, "c-warm") : "",
    w ? vchip("clock", `${windowText(w)[0].toUpperCase() + windowText(w).slice(1)} · ${kr(w.avg)}`, "c-ok") : "",
  ].filter(Boolean)) + priceChart(pts);
}

// Visa priset där man trycker eller drar i diagrammet
let priceTouch = false;
function priceSelect(ev) {
  const svg = document.querySelector("[data-pchart]");
  if (!svg || !pricePts.length) return;
  const r = svg.getBoundingClientRect();
  const i = Math.max(0, Math.min(pricePts.length - 1, Math.floor(((ev.clientX - r.left) / r.width) * pricePts.length)));
  svg.querySelectorAll(".sel").forEach((el) => el.classList.remove("sel"));
  svg.querySelector(`[data-i="${i}"]`)?.classList.add("sel");
  $("pinfo").textContent = priceInfo(i);
  holdSheetUntil = Date.now() + 6000;
}
document.addEventListener("pointerdown", (ev) => {
  if (ev.target.closest("[data-pchart]")) { priceTouch = true; priceSelect(ev); }
});
document.addEventListener("pointermove", (ev) => { if (priceTouch) priceSelect(ev); });
document.addEventListener("pointerup", () => { priceTouch = false; });
document.addEventListener("pointercancel", () => { priceTouch = false; });

function renderSheet(force = false) {
  if (!openSheet || !D) return;
  if (!force && Date.now() < holdSheetUntil) return;
  const { type, id } = openSheet;
  const room = D.rooms.find((r) => r.id === id);
  const html = type === "room" && room ? roomSheet(room) : type === "lights" ? lightsSheet() : type === "car" ? carSheet()
    : type === "pump" ? pumpSheet() : type === "price" ? priceSheet() : type === "people" ? peopleSheet() : "";
  setHTML($("sheet-body"), html);
}

function showSheet(type, id) {
  openSheet = { type, id };
  $("sheet-body")._html = null;
  renderSheet(true);
  if (!$("sheet").open) $("sheet").showModal();
}

// --- Styrning --------------------------------------------------------
async function api(path, body) {
  const res = await fetch("api/" + path, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
  return data;
}

async function call(domain, service, entity_id, data, optimistic) {
  if (optimistic) { optimistic(); render(); }
  try {
    await api("service", { domain, service, entity_id, data });
  } catch (err) {
    setStatus("Kunde inte: " + err.message, true);
  }
  setTimeout(refresh, 350);
}

// Lampor kan vara både light.* och switch.* (smarta kontakter): ett anrop per domän
function setLights(ids, on) {
  for (const domain of new Set(ids.map(domainOf))) {
    const group = ids.filter((e) => domainOf(e) === domain);
    call(domain, on ? "turn_on" : "turn_off", group, undefined, () => group.forEach((e) => { if (st(e)) st(e).s = on ? "on" : "off"; }));
  }
}

document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-act]");
  if (ev.target === $("sheet")) return $("sheet").close(); // klick utanför popupen
  if (!el || !el.dataset.act) return;
  const { act, id } = el.dataset, S = D?.settings;
  switch (act) {
    case "room": return showSheet("room", id);
    case "lights": case "car": case "pump": case "price": case "people": return showSheet(act);
    case "close": return $("sheet").close();
    case "all-off": return setLights(allLights().filter((e) => st(e)?.s === "on"), false);
    case "all-on": return setLights(allLights(), true);
    case "room-off": case "room-on": {
      const room = D.rooms.find((r) => r.id === id);
      return setLights(roomLights(room), act === "room-on");
    }
    case "toggle": return call(domainOf(id), "toggle", [id], undefined, () => { st(id).s = st(id).s === "on" ? "off" : "on"; });
    case "lock": return call("lock", "lock", [S.car_lock]);
    case "unlock":
      if (!(confirmUntil.unlock > Date.now())) {
        confirmUntil.unlock = Date.now() + 4000;
        setTimeout(() => renderSheet(true), 4100);
        return renderSheet(true);
      }
      confirmUntil.unlock = 0;
      return call("lock", "unlock", [S.car_lock]);
    case "climate": {
      const d = domainOf(S.car_climate);
      return call(d, d === "button" ? "press" : "turn_on", [S.car_climate]);
    }
  }
});

document.addEventListener("input", (ev) => {
  if (ev.target.dataset.bright) holdSheetUntil = Date.now() + 1500;
});
document.addEventListener("change", (ev) => {
  const id = ev.target.dataset.bright;
  if (!id) return;
  holdSheetUntil = Date.now() + 1200;
  call("light", "turn_on", [id], { brightness_pct: Number(ev.target.value) });
});
$("sheet").addEventListener("close", () => { openSheet = null; });

// --- Uppdatering -----------------------------------------------------
function setStatus(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}

function render() {
  renderClock();
  renderHeader();
  renderOutdoor();
  renderRooms();
  renderHouse();
  renderSheet();
}

async function refresh() {
  if (document.hidden || location.hash) return;
  try {
    D = await api("dashboard");
    render();
    setStatus((D.demo ? "Demoläge · " : "") + "Uppdaterad " + new Date().toLocaleTimeString("sv-SE"));
  } catch (err) {
    setStatus("Ingen kontakt med Home Assistant", true);
  }
}

refresh();
setInterval(refresh, UPDATE_MS);
setInterval(renderClock, 10000);
document.addEventListener("visibilitychange", refresh);
