"""Påhittat hem för demoläget, så att Glimt går att prova utan Home Assistant."""
from __future__ import annotations

import math
import random
import time
from datetime import datetime, timedelta


def _light(eid, name, on, brightness=200, dim=True):
    return eid, ("on" if on else "off"), {
        "friendly_name": name,
        "brightness": brightness if on else None,
        "supported_color_modes": ["brightness"] if dim else ["onoff"],
    }


def _sensor(eid, name, value, unit="", dc=""):
    a = {"friendly_name": name}
    if unit:
        a["unit_of_measurement"] = unit
    if dc:
        a["device_class"] = dc
    return eid, str(value), a


def _prices(day: datetime, seed: int):
    rnd = random.Random(seed)
    out = []
    for h in range(24):
        base = 1.2 + 0.9 * math.sin((h - 5) / 24 * 2 * math.pi) ** 2 + (0.8 if h in (7, 8, 17, 18, 19) else 0)
        start = day.replace(hour=h, minute=0, second=0, microsecond=0)
        out.append({"start": start.isoformat(), "end": (start + timedelta(hours=1)).isoformat(),
                    "value": round(base + rnd.uniform(-0.3, 0.3), 2)})
    return out


class DemoHomeAssistant:
    def __init__(self):
        today = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        rows = [
            # Kök
            _light("light.kok_tak", "Kök tak", True), _light("light.kok_bank", "Köksbänk", True, 255),
            _light("light.kok_fonster", "Kök fönster", True, 120), _light("light.kok_skap", "Ovan skåp", True, 90, dim=False),
            _sensor("sensor.kok_temperatur", "Kök temperatur", 21.4, "°C", "temperature"),
            _sensor("sensor.kylskap_temperatur", "Kylskåp temperatur", 4.1, "°C", "temperature"),
            ("switch.kaffe_barnlas", "off", {"friendly_name": "Kaffebryggare barnlås"}),
            # Vardagsrum
            _light("light.vardagsrum_tak", "Vardagsrum tak", False), _light("light.golvlampa", "Golvlampa", True, 150),
            _light("light.fonsterlampa", "Fönsterlampa", True, 80),
            _sensor("sensor.vardagsrum_temperatur", "Vardagsrum temperatur", 20.7, "°C", "temperature"),
            _sensor("sensor.vardagsrum_luftfuktighet", "Vardagsrum luftfuktighet", 38, "%", "humidity"),
            _sensor("sensor.vardagsrum_co2", "Vardagsrum koldioxid", 612, "ppm", "carbon_dioxide"),
            # Hall
            _light("light.hall_tak", "Hall tak", True), _light("light.entre", "Entré", True, 180),
            _sensor("sensor.hall_temperatur", "Hall temperatur", 20.7, "°C", "temperature"),
            # Kontor
            _light("light.kontor_tak", "Kontor tak", False), _light("light.skrivbord", "Skrivbordslampa", True, 230),
            _light("light.brytare_kontor_led", "Brytare kontor LED", True, 255),
            # Sovrum
            _light("light.sovrum_tak", "Sovrum tak", False), _light("light.sanglampa", "Sänglampa", False),
            _sensor("sensor.sovrum_temperatur", "Sovrum temperatur", 19.3, "°C", "temperature"),
            # Garage
            ("cover.garageport", "closed", {"friendly_name": "Garageport", "device_class": "garage"}),
            _light("light.garage", "Garage", False, dim=False),
            _sensor("sensor.garage_temperatur", "Garage temperatur", 6.8, "°C", "temperature"),
            # Ute
            _light("light.fasad", "Fasad", True, dim=False), _light("light.altan", "Altan", False),
            # Hus
            ("weather.hem", "cloudy", {"friendly_name": "Hem", "temperature": 0.7}),
            _sensor("sensor.ute_temperatur", "Ute temperatur", 0.6, "°C", "temperature"),
            _sensor("sensor.inne_medel", "Inne medel", 21.2, "°C", "temperature"),
            ("sensor.nordpool", "2.05", {"friendly_name": "Elpris", "unit_of_measurement": "SEK/kWh",
                                        "raw_today": _prices(today, 1), "raw_tomorrow": _prices(today + timedelta(days=1), 2),
                                        "tomorrow_valid": True}),
            _sensor("sensor.forbrukning", "Förbrukning", 1.57, "kW", "power"),
            _sensor("sensor.solceller", "Solceller", 0.0, "kW", "power"),
            # Värmepump (F1245)
            _sensor("sensor.nibe_driftlage", "Driftläge", "Värme"),
            _sensor("sensor.nibe_kompressor_hz", "Kompressorfrekvens", 31, "Hz", "frequency"),
            _sensor("sensor.nibe_gradminuter", "Gradminuter", -141, "DM"),
            _sensor("sensor.nibe_tillsats", "Tillsats", 0.0, "kW", "power"),
            _sensor("sensor.nibe_bt2_framledning", "Framledning (BT2)", 34.5, "°C", "temperature"),
            _sensor("sensor.nibe_bt7_varmvatten", "Varmvatten (BT7)", 48.2, "°C", "temperature"),
            _sensor("sensor.nibe_bt10_kb_in", "Köldbärare in (BT10)", 2.1, "°C", "temperature"),
            # Bil
            _sensor("sensor.xc40_batteri", "XC40 batteri", 69, "%", "battery"),
            _sensor("sensor.xc40_rackvidd", "XC40 räckvidd", 200, "km", "distance"),
            _sensor("sensor.xc40_laddning", "XC40 laddning", "Ej inkopplad"),
            _sensor("sensor.xc40_status", "XC40 status", "Parkerad"),
            ("lock.xc40_las", "locked", {"friendly_name": "XC40 lås"}),
            ("button.xc40_starta_klimat", "unknown", {"friendly_name": "XC40 starta klimat"}),
            ("binary_sensor.xc40_klimat", "off", {"friendly_name": "XC40 klimat"}),
            # Övrigt
            _sensor("sensor.post_idag", "Post", "Post idag"),
            _sensor("sensor.karl_2", "Kärl 2", "om 3 dagar"),
            ("sensor.dagsbrief", "Imorgon blir det mildare än på länge, med regn under dagen. "
                                 "Elpriset är lägre imorgon och billigast kl 02–04.",
             {"friendly_name": "Dagsbrief"}),
            ("sun.sun", "below_horizon", {"next_rising": (today + timedelta(days=1, hours=8, minutes=42)).isoformat()}),
            ("person.anna", "home", {"friendly_name": "Anna"}),
            ("person.erik", "home", {"friendly_name": "Erik"}),
            ("person.saga", "Skolan", {"friendly_name": "Saga"}),
            ("person.olle", "not_home", {"friendly_name": "Olle"}),
        ]
        self._states = {eid: {"entity_id": eid, "state": s, "attributes": a,
                              "last_changed": datetime.now().astimezone().isoformat()} for eid, s, a in rows}
        now = datetime.now().astimezone()
        for eid, ago in (("person.anna", timedelta(hours=5, minutes=12)), ("person.erik", timedelta(minutes=48)),
                         ("person.saga", timedelta(hours=7)), ("person.olle", timedelta(days=2, hours=1))):
            self._states[eid]["last_changed"] = (now - ago).isoformat()
        self._areas = [
            ("kok", "Kök", ["light.kok_tak", "light.kok_bank", "light.kok_fonster", "light.kok_skap", "sensor.kylskap_temperatur",
                     "sensor.kok_temperatur", "switch.kaffe_barnlas"]),
            ("vardagsrum", "Vardagsrum", ["light.vardagsrum_tak", "light.golvlampa", "light.fonsterlampa",
                                          "sensor.vardagsrum_temperatur", "sensor.vardagsrum_luftfuktighet",
                                          "sensor.vardagsrum_co2"]),
            ("hall", "Hall & entré", ["light.hall_tak", "light.entre", "sensor.hall_temperatur"]),
            ("kontor", "Kontor", ["light.kontor_tak", "light.skrivbord", "light.brytare_kontor_led"]),
            ("sovrum", "Sovrum", ["light.sovrum_tak", "light.sanglampa", "sensor.sovrum_temperatur"]),
            ("garage", "Garage", ["cover.garageport", "light.garage", "sensor.garage_temperatur"]),
            ("ute", "Ute", ["light.fasad", "light.altan", "sensor.ute_temperatur"]),
        ]

    def default_settings(self) -> dict:
        return {
            "weather": "weather.hem", "outdoor_temp": "sensor.ute_temperatur", "indoor_temp": "sensor.inne_medel",
            "price": "sensor.nordpool", "price_tibber": "1", "power": "sensor.forbrukning", "solar": "sensor.solceller",
            "pump_name": "Värmepump", "pump_entities": [
                "sensor.nibe_driftlage", "sensor.nibe_kompressor_hz", "sensor.nibe_gradminuter", "sensor.nibe_tillsats",
                "sensor.nibe_bt2_framledning", "sensor.nibe_bt7_varmvatten", "sensor.nibe_bt10_kb_in"],
            "car_name": "Volvo XC40", "car_battery": "sensor.xc40_batteri", "car_range": "sensor.xc40_rackvidd",
            "car_charging": "sensor.xc40_laddning", "car_lock": "lock.xc40_las",
            "car_climate": "button.xc40_starta_klimat", "car_entities": ["sensor.xc40_status", "binary_sensor.xc40_klimat"],
            "chips": ["sensor.post_idag", "sensor.karl_2"], "brief": "sensor.dagsbrief",
            "room_temp": {"kok": "sensor.kok_temperatur"},
        }

    def states(self):
        # Låt temperaturerna röra sig lite så att man ser att sidan lever
        for eid in ("sensor.ute_temperatur", "sensor.inne_medel", "sensor.nibe_bt2_framledning"):
            st = self._states[eid]
            st["state"] = f"{float(st['state']) + random.uniform(-0.05, 0.05):.1f}"
        return list(self._states.values())

    def areas(self):
        return [{"id": i, "name": n, "entities": e} for i, n, e in self._areas]

    def auto_hidden(self):
        # Som HA:s entity_category: LED-indikatorer och barnlås är "konfiguration"
        return {"light.brytare_kontor_led", "switch.kaffe_barnlas"}

    def addon_link(self, name):
        return "/hassio/ingress/demo_nibepilot"

    def tibber_prices(self, start, end):
        # Samma format som tibber.get_prices i HA
        day = datetime.fromisoformat(start).astimezone()
        rows = []
        for d in range(2):
            for p in _prices(day + timedelta(days=d), 10 + d):
                rows.append({"start_time": p["start"].replace("T", " "), "price": p["value"]})
        return {"prices": {"Hemma": rows}}

    def history(self, entity_id, start):
        now = time.time()
        midnight = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        out = []
        t = start.timestamp()
        while t <= now:
            h = (t - midnight) / 3600 % 24
            out.append((t, round(-1.3 + 1.9 * math.sin((h - 9.5) / 24 * 2 * math.pi), 1)))
            t += 600
        return out

    def call(self, domain, service, data):
        for eid in data["entity_id"]:
            st = self._states[eid]
            if domain in ("light", "switch"):
                on = {"turn_on": True, "turn_off": False}.get(service, st["state"] != "on")
                st["state"] = "on" if on else "off"
                if domain == "switch":
                    pass
                elif on:
                    pct = data.get("brightness_pct")
                    st["attributes"]["brightness"] = round(pct * 2.55) if pct else st["attributes"].get("brightness") or 200
                else:
                    st["attributes"]["brightness"] = None
            elif domain == "lock":
                st["state"] = "locked" if service == "lock" else "unlocked"
            elif domain == "cover":
                st["state"] = {"open_cover": "open", "close_cover": "closed"}.get(
                    service, "closed" if st["state"] == "open" else "open")
            elif domain == "button":
                self._states["binary_sensor.xc40_klimat"]["state"] = "on"
            st["last_changed"] = datetime.now().astimezone().isoformat()
