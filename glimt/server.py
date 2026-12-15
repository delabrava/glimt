"""Glimt: server för ett Home Assistant-tillägg med ingress.

Serverar dashboarden i ./www och ett litet API som den använder:

  GET  api/dashboard  allt som startsidan behöver, i ett anrop
  GET  api/entities   alla entiteter (för inställningssidan)
  GET  api/settings   inställningarna
  POST api/settings   spara inställningarna
  POST api/service    slå av/på, lås, starta klimat osv.

Bara Pythons standardbibliotek. Utan SUPERVISOR_TOKEN körs ett demoläge
med påhittade värden: python3 server.py, öppna http://localhost:8099
"""
from __future__ import annotations

import base64
import json
import mimetypes
import os
import socket
import struct
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8099"))
WWW = Path(__file__).parent / "www"
TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
DEMO = not TOKEN
DATA = Path(os.environ.get("GLIMT_DATA") or ("/data" if not DEMO else Path(__file__).parent / ".demo-data"))

# Ingress-proxyn i HA har alltid den här adressen. Allt annat nekas.
INGRESS_IP = "172.30.32.2"

# Vilka entiteter i rummen som skickas till dashboarden
# Ett rum har en plats per givare och valfritt antal lampor
ROOM_SLOTS = ("temp", "humidity", "air")
LIGHT_DOMAINS = ("light", "switch")  # en smart kontakt kan vara en lampa
# Förslag för luftkvalitet, i den här ordningen
AIR_CLASSES = ("carbon_dioxide", "aqi", "pm25", "volatile_organic_compounds",
               "volatile_organic_compounds_parts", "pm10", "pm1")
AREA_ATTRS = {"friendly_name", "unit_of_measurement", "device_class", "brightness",
              "supported_color_modes", "icon", "current_temperature"}

# Vad dashboarden får göra, och bara med entiteter den känner till
ALLOWED_SERVICES = {
    "light": {"turn_on", "turn_off", "toggle"},
    "switch": {"turn_on", "turn_off", "toggle"},
    "fan": {"turn_on", "turn_off", "toggle"},
    "input_boolean": {"turn_on", "turn_off", "toggle"},
    "cover": {"open_cover", "close_cover", "stop_cover", "toggle"},
    "lock": {"lock", "unlock"},
    "button": {"press"},
    "climate": {"turn_on", "turn_off"},
}

DEFAULT_SETTINGS = {
    "weather": "", "outdoor_temp": "", "indoor_temp": "",
    "price": "", "power": "", "solar": "",
    "price_tibber": "",       # "1" = hämta prisdiagram med tibber.get_prices
    "price_tibber_home": "",  # vilket hem i Tibber, om det finns flera
    "pump_name": "Värmepump", "pump_entities": [],
    "pump_link": "",          # "Fler detaljer"; tomt = hitta NibePilot automatiskt
    "car_name": "Bil", "car_battery": "", "car_range": "", "car_charging": "",
    "car_lock": "", "car_climate": "", "car_entities": [],
    "chips": [], "brief": "",
    # rum-id -> {"enabled", "temp", "humidity", "air", "lights"}.
    # Rum som saknas här får ett förslag utifrån vad som ligger i rummet i HA.
    "rooms": {},
}
ENTITY_KEYS = ["weather", "outdoor_temp", "indoor_temp", "price", "power", "solar",
               "car_battery", "car_range", "car_charging", "car_lock", "car_climate", "brief"]
LIST_KEYS = ["pump_entities", "car_entities", "chips"]


# --- Home Assistant --------------------------------------------------------
class HomeAssistant:
    API = "http://supervisor/core/api"

    def _req(self, method: str, path: str, body=None, raw=False):
        req = urllib.request.Request(
            self.API + path, method=method,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=15) as res:
            data = res.read()
            return data.decode() if raw else json.loads(data or b"null")

    def states(self) -> list[dict]:
        return self._req("GET", "/states")

    def areas(self) -> list[dict]:
        # Rummen finns bara i HA:s register; via en mall går de att läsa med REST.
        tpl = (
            "{% set ns = namespace(out=[]) %}"
            "{% for a in areas() %}"
            "{% set ns.out = ns.out + [{'id': a, 'name': area_name(a), 'entities': area_entities(a)}] %}"
            "{% endfor %}{{ ns.out | tojson }}"
        )
        return json.loads(self._req("POST", "/template", {"template": tpl}, raw=True))

    def history(self, entity_id: str, start: datetime) -> list[tuple[float, float]]:
        q = urllib.parse.urlencode({"filter_entity_id": entity_id})
        path = f"/history/period/{urllib.parse.quote(start.isoformat())}?{q}&minimal_response&no_attributes"
        rows = (self._req("GET", path) or [[]])[0]
        out = []
        for r in rows:
            try:
                ts = datetime.fromisoformat(r["last_changed"]).timestamp()
                out.append((ts, float(r["state"])))
            except (KeyError, ValueError, TypeError):
                pass
        return out

    def call(self, domain: str, service: str, data: dict):
        self._req("POST", f"/services/{domain}/{service}", data)

    def addon_link(self, name: str) -> str:
        """Adressen till ett tilläggs sida i HA, t.ex. /hassio/ingress/abcd1234_nibepilot."""
        req = urllib.request.Request("http://supervisor/addons", headers={"Authorization": f"Bearer {TOKEN}"})
        with urllib.request.urlopen(req, timeout=10) as res:
            addons = json.loads(res.read()).get("data", {}).get("addons", [])
        for a in addons:
            if a.get("slug", "").split("_")[-1] == name or a.get("name", "").lower() == name:
                return f"/hassio/ingress/{a['slug']}"
        return ""

    def tibber_prices(self, start: str, end: str) -> dict:
        res = self._req("POST", "/services/tibber/get_prices?return_response", {"start": start, "end": end})
        return (res or {}).get("service_response", {})

    def auto_hidden(self) -> set[str]:
        """Entiteter som HA märker som konfiguration/diagnostik, t.ex. LED-indikatorer.

        Används bara för att inte föreslå dem i rummen. Det står bara i
        entitetsregistret, som bara går att läsa via WebSocket.
        """
        entries = ws_command("config/entity_registry/list")
        return {e["entity_id"] for e in entries if e.get("entity_category") in ("config", "diagnostic")}


def ws_command(msg_type: str, timeout: float = 20):
    """Minimal WebSocket-klient (bara standardbiblioteket): logga in, skicka ett kommando, läs svaret."""
    sock = socket.create_connection(("supervisor", 80), timeout=timeout)
    try:
        key = base64.b64encode(os.urandom(16)).decode()
        sock.sendall((f"GET /core/websocket HTTP/1.1\r\nHost: supervisor\r\nUpgrade: websocket\r\n"
                      f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = bytearray()
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                raise ConnectionError("websocket: anslutningen stängdes")
            buf += chunk
        head, _, rest = bytes(buf).partition(b"\r\n\r\n")
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise ConnectionError("websocket: uppgraderingen nekades")
        buf = bytearray(rest)

        def read(n: int) -> bytes:
            while len(buf) < n:
                chunk = sock.recv(65536)
                if not chunk:
                    raise ConnectionError("websocket: anslutningen stängdes")
                buf.extend(chunk)
            out = bytes(buf[:n])
            del buf[:n]
            return out

        def recv() -> dict:
            payload = bytearray()
            while True:
                b0, b1 = read(2)
                n = b1 & 0x7F
                if n == 126:
                    n = struct.unpack(">H", read(2))[0]
                elif n == 127:
                    n = struct.unpack(">Q", read(8))[0]
                data = read(n)
                op = b0 & 0x0F
                if op == 8:
                    raise ConnectionError("websocket: stängd av HA")
                if op in (0, 1, 2):
                    payload += data
                    if b0 & 0x80:
                        return json.loads(payload)

        def send(obj: dict):
            data = json.dumps(obj).encode()
            mask = os.urandom(4)
            n = len(data)
            hdr = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else
                                   bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else
                                   bytes([0x80 | 127]) + struct.pack(">Q", n))
            sock.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

        recv()  # auth_required
        send({"type": "auth", "access_token": TOKEN})
        if recv().get("type") != "auth_ok":
            raise PermissionError("websocket: inloggningen misslyckades")
        send({"id": 1, "type": msg_type})
        while True:
            msg = recv()
            if msg.get("id") == 1 and msg.get("type") == "result":
                if not msg.get("success"):
                    raise RuntimeError(f"websocket: {msg.get('error')}")
                return msg["result"]
    finally:
        sock.close()


if DEMO:
    from demo import DemoHomeAssistant
    ha = DemoHomeAssistant()
else:
    ha = HomeAssistant()


# --- Inställningar -------------------------------------------------------
_settings_lock = threading.Lock()


def load_settings() -> dict:
    s = dict(DEFAULT_SETTINGS)
    try:
        s.update(json.loads((DATA / "glimt.json").read_text()))
    except (OSError, ValueError):
        if DEMO:
            s.update(ha.default_settings())
    return s


def clean_room(r) -> dict:
    r = r if isinstance(r, dict) else {}
    out = {"enabled": bool(r.get("enabled", True))}
    for slot in ROOM_SLOTS:
        out[slot] = str(r.get(slot) or "").strip()[:200]
    lights = r.get("lights") if isinstance(r.get("lights"), list) else []
    out["lights"] = list(dict.fromkeys(str(x).strip() for x in lights if str(x).strip()))
    return out


def clean_settings(raw: dict) -> dict:
    out = dict(DEFAULT_SETTINGS)
    for k, default in DEFAULT_SETTINGS.items():
        v = raw.get(k, default)
        if k == "rooms":
            out[k] = {str(a): clean_room(b) for a, b in v.items()} if isinstance(v, dict) else {}
        elif isinstance(default, list):
            out[k] = [str(x).strip() for x in v if str(x).strip()] if isinstance(v, list) else []
        else:
            out[k] = str(v).strip()[:200]
    return out


def save_settings(s: dict):
    with _settings_lock:
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = DATA / "glimt.json.tmp"
        tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2))
        tmp.replace(DATA / "glimt.json")


def configured_ids(s: dict) -> set[str]:
    ids = {s[k] for k in ENTITY_KEYS if s.get(k)}
    for k in LIST_KEYS:
        ids.update(s.get(k, []))
    return ids


def suggest_room(area: dict, by_id: dict, skip: set[str], s: dict) -> dict:
    """Förslag för ett rum som inte är inställt än, utifrån rummet i HA.

    Tar också hänsyn till inställningar från version 0.2 (hidden_areas,
    hidden_entities, room_temp), så att de följer med.
    """
    old_hidden = set(s.get("hidden_entities", []))
    ents = [e for e in area["entities"] if e in by_id and e not in skip and e not in old_hidden]

    def first(dc_list):
        for dc in dc_list:
            for e in ents:
                if e.startswith("sensor.") and by_id[e].get("attributes", {}).get("device_class") == dc:
                    return e
        return ""

    temp = s.get("room_temp", {}).get(area["id"]) or first(("temperature",))
    lights = [e for e in ents if e.startswith("light.")]
    return {
        "enabled": area["id"] not in s.get("hidden_areas", []) and bool(lights or temp),
        "temp": temp, "humidity": first(("humidity",)), "air": first(AIR_CLASSES), "lights": lights,
    }


def effective_rooms(s: dict, areas: list, by_id: dict) -> list[dict]:
    """Alla rum i HA:s ordning, med sparad inställning eller förslag."""
    skip = auto_hidden()
    out = []
    for a in areas:
        saved = s["rooms"].get(a["id"])
        r = clean_room(saved) if saved is not None else suggest_room(a, by_id, skip, s)
        # "Ny" bara för rum som tillkommit i HA efter att man sparat en gång
        out.append({"id": a["id"], "name": a["name"], "new": saved is None and bool(s["rooms"]), **r})
    return out


def room_ids(r: dict) -> list[str]:
    return [r[k] for k in ROOM_SLOTS if r[k]] + r["lights"]


# --- Cache, så att flera skärmar inte belastar HA -----------------------
class Cache:
    def __init__(self):
        self.lock = threading.Lock()
        self.items: dict[str, tuple[float, object]] = {}

    def get(self, key: str, max_age: float, fn):
        with self.lock:
            hit = self.items.get(key)
            if hit and time.time() - hit[0] < max_age:
                return hit[1]
        value = fn()
        with self.lock:
            self.items[key] = (time.time(), value)
        return value

    def clear(self):
        with self.lock:
            self.items.clear()


cache = Cache()
_warned = False


def auto_hidden() -> set[str]:
    """Konfiguration/diagnostik-entiteter. Fungerar det inte visas allt, hellre än inget."""
    def fetch():
        global _warned
        try:
            return ha.auto_hidden()
        except Exception as exc:
            if not _warned:
                print(f"[Glimt] Kunde inte läsa entitetsregistret, visar alla entiteter: {exc}")
                _warned = True
            return set()
    return cache.get("auto_hidden", 120, fetch)


def outdoor_history(entity_id: str) -> dict | None:
    """Kurva för senaste dygnet plus max/min sedan midnatt."""
    if not entity_id:
        return None
    now = datetime.now().astimezone()
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    start = min(midnight, now - timedelta(hours=24))
    pts = ha.history(entity_id, start.astimezone(timezone.utc))
    today = [p for p in pts if p[0] >= midnight.timestamp()]
    curve = [p for p in pts if p[0] >= (now - timedelta(hours=24)).timestamp()]
    step = max(1, len(curve) // 150)
    res = {"points": [[round(t * 1000), v] for t, v in curve[::step]]}
    if today:
        hi = max(today, key=lambda p: p[1])
        lo = min(today, key=lambda p: p[1])
        res.update(max=hi[1], max_at=hi[0] * 1000, min=lo[1], min_at=lo[0] * 1000)
    return res


def tibber_prices(home: str) -> list[list[float]]:
    """Priser för i dag och i morgon via tibber.get_prices: [[start_ms, slut_ms, pris], ...].

    Fungerar med både tim- och kvartspriser; varje period slutar där nästa börjar.
    """
    today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    fmt = "%Y-%m-%d %H:%M:%S"
    resp = ha.tibber_prices(today.strftime(fmt), (today + timedelta(days=2)).strftime(fmt))
    homes = resp.get("prices") or {}
    if not homes:
        raise RuntimeError("Tibber gav inga priser")
    rows = homes.get(home) if home in homes else next(iter(homes.values()))
    pts = []
    for r in rows:
        t = r["start_time"]
        dt = t if isinstance(t, datetime) else datetime.fromisoformat(str(t))
        pts.append([dt.timestamp() * 1000, float(r["price"])])
    pts.sort()
    out = []
    for i, (start, price) in enumerate(pts):
        if i + 1 < len(pts):
            end = pts[i + 1][0]
        else:
            end = start + (start - pts[i - 1][0] if i else 3600e3)
        out.append([start, end, round(price, 4)])
    return out


def pump_link(s: dict) -> str:
    """Länk för "Fler detaljer" hos värmepumpen: inställningen, annars NibePilot om det finns."""
    if s["pump_link"]:
        return s["pump_link"]
    def fetch():
        try:
            return ha.addon_link("nibepilot")
        except Exception as exc:
            print(f"[Glimt] Kunde inte hitta NibePilot: {exc}")
            return ""
    return cache.get("pump_link", 600, fetch)


def dashboard() -> dict:
    s = load_settings()
    states = cache.get("states", 1.5, ha.states)
    areas = cache.get("areas", 60, ha.areas)
    by_id = {st["entity_id"]: st for st in states}
    wanted = configured_ids(s)

    rooms = [r for r in effective_rooms(s, areas, by_id) if r["enabled"]]
    area_ids: set[str] = set()
    for r in rooms:
        area_ids.update(room_ids(r))

    slim = {}
    for eid, st in by_id.items():
        domain = eid.split(".")[0]
        if eid in wanted:
            attrs = st.get("attributes", {})
        elif eid in area_ids:
            attrs = {k: v for k, v in st.get("attributes", {}).items() if k in AREA_ATTRS}
        elif domain == "person" or eid == "sun.sun":
            attrs = {k: v for k, v in st.get("attributes", {}).items()
                     if k in ("friendly_name", "next_rising", "next_setting", "entity_picture")}
        else:
            continue
        slim[eid] = {"s": st["state"], "a": attrs, "t": st.get("last_changed")}

    outdoor = None
    if s["outdoor_temp"]:
        try:
            outdoor = cache.get("hist:" + s["outdoor_temp"], 300, lambda: outdoor_history(s["outdoor_temp"]))
        except Exception:
            outdoor = None
    prices = None
    if s["price_tibber"]:
        def fetch():
            try:
                return tibber_prices(s["price_tibber_home"])
            except Exception as exc:
                print(f"[Glimt] tibber.get_prices misslyckades: {exc}")
                return None
        # Morgondagens priser kommer vid lunch; hämta om var 15:e minut och vid datumbyte
        prices = cache.get(f"tibber:{datetime.now():%Y-%m-%d}:{s['price_tibber_home']}", 900, fetch)
    return {"settings": s, "rooms": rooms, "states": slim, "outdoor": outdoor, "prices": prices,
            "pump_link": pump_link(s), "demo": DEMO}


def all_entities() -> dict:
    """Allt till inställningssidan: alla entiteter och alla rum, även dolda."""
    s = load_settings()
    states = cache.get("states", 1.5, ha.states)
    areas = cache.get("areas", 60, ha.areas)
    by_id = {st["entity_id"]: st for st in states}
    area_of = {}
    for a in areas:
        for e in a["entities"]:
            area_of[e] = a["name"]
    out = []
    for st in states:
        a = st.get("attributes", {})
        out.append({
            "id": st["entity_id"], "name": a.get("friendly_name", st["entity_id"]),
            "state": st["state"], "unit": a.get("unit_of_measurement", ""),
            "dc": a.get("device_class", ""), "area": area_of.get(st["entity_id"], ""),
        })
    return {"entities": sorted(out, key=lambda e: e["id"]), "rooms": effective_rooms(s, areas, by_id)}


def known_ids() -> set[str]:
    d = dashboard()
    ids = configured_ids(d["settings"])
    for r in d["rooms"]:
        ids.update(room_ids(r))
    return ids


def call_service(body: dict) -> tuple[int, dict]:
    domain, service = body.get("domain", ""), body.get("service", "")
    targets = body.get("entity_id")
    targets = targets if isinstance(targets, list) else [targets]
    if service not in ALLOWED_SERVICES.get(domain, set()):
        return 403, {"error": "tjänsten är inte tillåten"}
    known = known_ids()
    if not targets or any(not isinstance(t, str) or t.split(".")[0] != domain or t not in known for t in targets):
        return 403, {"error": "okänd entitet"}
    data = {"entity_id": targets}
    if domain == "light" and service == "turn_on" and "brightness_pct" in body.get("data", {}):
        data["brightness_pct"] = max(1, min(100, int(body["data"]["brightness_pct"])))
    ha.call(domain, service, data)
    cache.items.pop("states", None)
    return 200, {"ok": True}


# --- HTTP -----------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _allowed(self) -> bool:
        return DEMO or self.client_address[0] in (INGRESS_IP, "127.0.0.1")

    def _send(self, code: int, body: bytes, ctype="application/json; charset=utf-8", cache_s=0):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", f"max-age={cache_s}" if cache_s else "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, data, code=200):
        self._send(code, json.dumps(data, ensure_ascii=False).encode())

    def _body(self) -> dict:
        length = min(int(self.headers.get("Content-Length", 0)), 256 * 1024)
        data = json.loads(self.rfile.read(length) or b"{}")
        if not isinstance(data, dict):
            raise ValueError
        return data

    def do_GET(self):
        if not self._allowed():
            return self._send(403, b"forbidden", "text/plain")
        path = self.path.split("?")[0]
        try:
            if path == "/api/dashboard":
                return self._json(dashboard())
            if path == "/api/entities":
                return self._json(all_entities())
            if path == "/api/settings":
                return self._json(load_settings())
        except Exception as exc:
            return self._json({"error": str(exc)}, 502)
        file = (WWW / (path.lstrip("/") or "index.html")).resolve()
        if not file.is_file() or WWW.resolve() not in file.parents:
            return self._send(404, b"not found", "text/plain")
        ctype = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        self._send(200, file.read_bytes(), ctype)

    def do_POST(self):
        if not self._allowed():
            return self._send(403, b"forbidden", "text/plain")
        try:
            body = self._body()
        except (ValueError, TypeError):
            return self._json({"error": "felaktig förfrågan"}, 400)
        try:
            if self.path == "/api/settings":
                save_settings(clean_settings(body))
                cache.clear()
                return self._json({"ok": True})
            if self.path == "/api/service":
                code, res = call_service(body)
                return self._json(res, code)
        except Exception as exc:
            return self._json({"error": str(exc)}, 502)
        self._send(404, b"not found", "text/plain")


if __name__ == "__main__":
    print(f"[Glimt] port {PORT}, {'DEMOLÄGE' if DEMO else 'ansluten till Home Assistant'}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
