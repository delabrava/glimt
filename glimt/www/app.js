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

// Vald temperaturgivare för rummet, annars den första som finns
function roomTemp(area) {
  const chosen = D.settings.room_temp?.[area.id];
  if (chosen && area.entities.includes(chosen)) return chosen;
  return area.entities.find((e) => st(e)?.a.device_class === "temperature" && domainOf(e) === "sensor");
}

function roomInfo(area) {
  const lights = area.entities.filter((e) => domainOf(e) === "light");
  const lit = lights.filter((e) => st(e)?.s === "on");
  const tempId = roomTemp(area);
  const t = tempId ? num(tempId) : null;
  const cover = area.entities.find((e) => domainOf(e) === "cover");
  const parts = [];
  if (cover) parts.push(st(cover).a.device_class === "garage" ? `Porten ${valText(cover).toLowerCase()}` : `${name(cover)} ${valText(cover).toLowerCase()}`);
  if (lights.length) parts.push(lit.length ? `${lit.length} ${lit.length === 1 ? "lampa tänd" : "lampor tända"}` : "Släckt");
  if (t != null) parts.push(temp(t));
  return { lights, lit, sub: parts.join(" · "), coverOpen: cover && st(cover).s === "open" };
}

function pill({ act, id = "", ic, title, sub = "", lit = false }) {
  return `<button class="card pill${lit ? " lit" : ""}" data-act="${act}" data-id="${esc(id)}">
    <span class="ic">${icon(ic)}</span>
    <span class="tx"><span class="nm">${esc(title)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</span>
  </button>`;
}
const allLights = () => D.areas.flatMap((a) => a.entities.filter((e) => domainOf(e) === "light"));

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
  const chip = (ic, text, cls = "") => chips.push(`<span class="chip">${icon(ic, "i " + cls)}${esc(text)}</span>`);
  if (st(S.indoor_temp)) chip("home", "Inne " + temp(num(S.indoor_temp)), "c-warm");
  if (st(S.price)) chip("flash", valText(S.price), "c-lit");
  const persons = Object.keys(D.states).filter((e) => domainOf(e) === "person");
  if (persons.length) chip("people", `${persons.filter((p) => st(p).s === "home").length} hemma`, "c-ok");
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
  setHTML($("rooms-title"), D.areas.length ? `${icon("sofaRoom")} Rum` : "");
  setHTML($("rooms"), D.areas.map((a) => {
    const r = roomInfo(a);
    let ic = roomIcon(a.name);
    if (ic === "garage" && r.coverOpen) ic = "garageOpen";
    return pill({ act: "room", id: a.id, ic, title: a.name, sub: r.sub, lit: r.lit.length > 0 || r.coverOpen });
  }).join(""));

  const lights = allLights(), lit = lights.filter((e) => st(e)?.s === "on");
  setHTML($("lights-title"), lights.length ? `${icon("bulbGroup")} Lampor` : "");
  setHTML($("lights"), !lights.length ? "" : [
    pill({ act: "all-off", ic: "bulbOff", title: "Släck allt", lit: lit.length > 0 }),
    pill({ act: "all-on", ic: "bulbOn", title: "Tänd allt" }),
    pill({ act: "lights", ic: "bulbGroup", title: "Alla lampor",
      sub: lit.length ? `${lit.length} ${lit.length === 1 ? "lampa tänd" : "lampor tända"}` : "Alla släckta", lit: lit.length > 0 }),
  ].join(""));
}

// Elpris: hitta billigaste två timmarna framåt (fungerar med tim- och kvartspriser)
function pricePoints(id) {
  const a = st(id)?.a || {};
  const raw = [...(a.raw_today || []), ...(a.tomorrow_valid !== false ? a.raw_tomorrow || [] : [])];
  return raw.map((p) => ({ start: new Date(p.start).getTime(), end: new Date(p.end).getTime(), v: Number(p.value) }))
    .filter((p) => Number.isFinite(p.v) && p.start < p.end);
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
  if (st(S.price)) {
    const w = cheapestWindow(pricePoints(S.price));
    cards.push(pill({ act: "price", ic: "flash", title: "Elpris", sub: [valText(S.price), windowText(w)].filter(Boolean).join(" · ") }));
  }
  setHTML($("house-title"), cards.length ? `${icon("home")} Hus & bil` : "");
  setHTML($("house"), cards.join(""));

  const b = st(S.brief);
  const text = b && (b.a.text || b.a.content || b.a.summary || b.a.message || (["unknown", "unavailable"].includes(b.s) ? "" : b.s));
  setHTML($("brief-wrap"), text ? `<h2 class="section-title">${icon("sparkles")} Dagsbrief</h2><div class="card brief">${esc(text)}</div>` : "");
}

// --- Popupfönster ----------------------------------------------------
function head(ic, title) {
  return `<div class="sh-head"><span class="ic">${icon(ic)}</span><h3>${esc(title)}</h3>
    <button class="x" data-act="close" aria-label="Stäng">${icon("close")}</button></div>`;
}
function lightRow(id) {
  const s = st(id), on = s.s === "on";
  const dim = (s.a.supported_color_modes || []).some((m) => m !== "onoff");
  const pct = on && s.a.brightness ? Math.round((s.a.brightness / 255) * 100) : 0;
  return `<div class="row"><div class="row-top"><span class="nm">${esc(name(id))}</span>
      ${on && dim ? `<span class="v">${pct} %</span>` : ""}
      <button class="sw" data-act="toggle" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${esc(name(id))}"></button></div>
    ${dim && on ? `<input type="range" min="1" max="100" value="${pct}" data-bright="${esc(id)}" aria-label="Ljusstyrka">` : ""}</div>`;
}
function valueRow(id, label = name(id)) {
  return `<div class="row"><div class="row-top"><span class="nm">${esc(label)}</span><span class="v">${esc(valText(id))}</span></div></div>`;
}

function roomSheet(area) {
  const r = roomInfo(area), ents = area.entities;
  const tempId = roomTemp(area);
  const facts = ents.filter((e) => e === tempId || (domainOf(e) === "sensor" && st(e)?.a.device_class === "humidity"))
    .map((e) => `<div class="fact"><b>${esc(valText(e))}</b><span>${st(e).a.device_class === "humidity" ? "Luftfuktighet" : "Temperatur"}</span></div>`);
  const covers = ents.filter((e) => domainOf(e) === "cover").map((e) => `<div class="row"><div class="row-top">
      <span class="nm">${esc(name(e))}</span><span class="v">${esc(valText(e))}</span>
      <button class="btn" data-act="cover" data-id="${esc(e)}">${st(e).s === "open" ? "Stäng" : "Öppna"}</button></div></div>`);
  const switches = ents.filter((e) => ["switch", "fan"].includes(domainOf(e))).map((e) => `<div class="row"><div class="row-top">
      <span class="nm">${esc(name(e))}</span><button class="sw" data-act="toggle" data-id="${esc(e)}" aria-pressed="${st(e).s === "on"}"></button></div></div>`);
  return head(roomIcon(area.name), area.name)
    + (facts.length ? `<div class="facts">${facts.join("")}</div>` : "")
    + covers.join("")
    + (r.lights.length ? `<div class="group-title">Lampor</div><div class="rows">${r.lights.map(lightRow).join("")}</div>` : "")
    + (switches.length ? `<div class="group-title">Övrigt</div><div class="rows">${switches.join("")}</div>` : "")
    + (r.lights.length ? `<div class="actions"><button class="btn" data-act="room-off" data-id="${esc(area.id)}">Släck rummet</button>
        <button class="btn" data-act="room-on" data-id="${esc(area.id)}">Tänd rummet</button></div>` : "");
}

function lightsSheet() {
  return head("bulbGroup", "Alla lampor") + D.areas.filter((a) => a.entities.some((e) => domainOf(e) === "light"))
    .map((a) => `<div class="group-title">${esc(a.name)}</div><div class="rows">${a.entities.filter((e) => domainOf(e) === "light").map(lightRow).join("")}</div>`).join("");
}

function carSheet() {
  const S = D.settings, lock = st(S.car_lock), locked = lock?.s === "locked";
  const facts = [[S.car_battery, "Batteri"], [S.car_range, "Räckvidd"], [S.car_charging, "Laddning"]]
    .filter(([id]) => st(id)).map(([id, l]) => `<div class="fact"><b>${esc(valText(id))}</b><span>${l}</span></div>`);
  const confirming = confirmUntil.unlock > Date.now();
  const actions = [];
  if (st(S.car_climate)) actions.push(`<button class="btn primary" data-act="climate">${icon("climate")} Starta klimat</button>`);
  if (lock) actions.push(locked
    ? `<button class="btn${confirming ? " warn" : ""}" data-act="unlock">${icon("unlock")} ${confirming ? "Tryck igen för att låsa upp" : "Lås upp"}</button>`
    : `<button class="btn primary" data-act="lock">${icon("lock")} Lås</button>`);
  return head("car", S.car_name || "Bil") + `<div class="facts">${facts.join("")}</div>`
    + `<div class="rows">${[S.car_lock, ...S.car_entities].filter(st).map((id) => valueRow(id)).join("")}</div>`
    + `<div class="actions">${actions.join("")}</div>`;
}

function pumpSheet() {
  const S = D.settings;
  return head("pump", S.pump_name || "Värmepump") + `<div class="rows">${S.pump_entities.filter(st).map((id) => valueRow(id)).join("")}</div>`;
}

function priceSheet() {
  const S = D.settings, pts = pricePoints(S.price), w = cheapestWindow(pts), now = Date.now();
  let chart = "";
  if (pts.length) {
    const max = Math.max(...pts.map((p) => p.v), 0.01), bw = 1000 / pts.length;
    const bars = pts.map((p, i) => {
      const h = Math.max(1, (p.v / max) * 120), cls = p.start <= now && now < p.end ? " now" : w && p.start >= w.start && p.end <= w.end ? " cheap" : "";
      return `<rect class="b${cls}" x="${(i * bw + bw * 0.15).toFixed(1)}" y="${130 - h}" width="${(bw * 0.7).toFixed(1)}" height="${h}" rx="2"/>`;
    }).join("");
    const labels = pts.map((p, i) => [p, i]).filter(([p]) => new Date(p.start).getMinutes() === 0 && new Date(p.start).getHours() % 6 === 0)
      .map(([p, i]) => `<span style="left:${((i / pts.length) * 100).toFixed(2)}%">${String(new Date(p.start).getHours()).padStart(2, "0")}</span>`).join("");
    chart = `<svg class="bars" viewBox="0 0 1000 130" preserveAspectRatio="none">${bars}</svg><div class="bar-labels">${labels}</div>`;
  }
  return head("flash", "Elpris") + `<div class="facts"><div class="fact"><b>${esc(valText(S.price))}</b><span>Just nu</span></div>
    ${w ? `<div class="fact"><b>${nf(w.avg, 2)} kr/kWh</b><span>Snitt, ${esc(windowText(w))}</span></div>` : ""}</div>${chart}`;
}

function renderSheet(force = false) {
  if (!openSheet || !D) return;
  if (!force && Date.now() < holdSheetUntil) return;
  const { type, id } = openSheet;
  const area = D.areas.find((a) => a.id === id);
  const html = type === "room" && area ? roomSheet(area) : type === "lights" ? lightsSheet() : type === "car" ? carSheet()
    : type === "pump" ? pumpSheet() : type === "price" ? priceSheet() : "";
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

function setLights(ids, on) {
  if (!ids.length) return;
  call("light", on ? "turn_on" : "turn_off", ids, undefined, () => ids.forEach((e) => { if (st(e)) st(e).s = on ? "on" : "off"; }));
}

document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-act]");
  if (ev.target === $("sheet")) return $("sheet").close(); // klick utanför popupen
  if (!el || !el.dataset.act) return;
  const { act, id } = el.dataset, S = D?.settings;
  switch (act) {
    case "room": return showSheet("room", id);
    case "lights": case "car": case "pump": case "price": return showSheet(act);
    case "close": return $("sheet").close();
    case "all-off": return setLights(allLights().filter((e) => st(e)?.s === "on"), false);
    case "all-on": return setLights(allLights(), true);
    case "room-off": case "room-on": {
      const a = D.areas.find((x) => x.id === id);
      return setLights(a.entities.filter((e) => domainOf(e) === "light"), act === "room-on");
    }
    case "toggle": return call(domainOf(id), "toggle", [id], undefined, () => { st(id).s = st(id).s === "on" ? "off" : "on"; });
    case "cover": return call("cover", st(id).s === "open" ? "close_cover" : "open_cover", [id]);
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
