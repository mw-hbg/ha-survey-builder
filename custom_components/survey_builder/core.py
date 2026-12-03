"""Survey Builder – core logic (files, validation, pages, short links).

Taken over unchanged from the former Pyscript version of the survey builder so that
existing surveys, answers, public pages and links keep working byte for byte. All
functions here are blocking and run in the executor; one lock serialises every file action.
Data format: see FORMAT.md. Identifiers stay German because they are part of the stored files.
"""

# ruff: noqa
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import struct
import threading
import time
import zlib
from urllib.parse import urlsplit
from dataclasses import dataclass, field

# Grenzen
MAX_KURZ = 500
MAX_LANG = 5000
MAX_SONST = 500
MAX_ANTWORTEN = 5000          # pro Umfrage
MAX_PRO_MINUTE = 120          # pro Umfrage (Spam-Bremse, reicht auch für viele Antworten auf einmal)
MAX_GESAMT_MINUTE = 300       # über alle Umfragen zusammen
MAX_BILD = 15 * 1024 * 1024   # nach Verkleinerung im Browser weit darunter
MAX_VIDEO = 100 * 1024 * 1024
MIN_ZEIT_MS = 2500            # schneller füllt kein Mensch eine Umfrage aus
PW_RUNDEN = 100000            # PBKDF2-Runden für den Passwort-Schlüssel (Browser rechnet dasselbe)

SYMBOL_ARTEN = ("standard", "emoji", "bild")
# Kurzlinks <öffentliche Adresse>/<code>: 4 Zeichen, mindestens eine Ziffer (HA-Seiten haben nie Ziffern)
KURZ_ZEICHEN = "abcdefghjkmnpqrstuvwxyz"
KURZ_ZIFFERN = "23456789"
# Eigene Kurzlinks (Wunschname): a-z, 0-9, Bindestrich, 3-30 Zeichen, mindestens eine Ziffer
# (HA-Seiten wie /lovelace oder /hacs haben keine Ziffern; HA-Dashboards gehen ohnehin vor)
WUNSCH_RE = re.compile(r"^(?=[a-z0-9-]*[0-9])[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$")
MAX_LINKS = 500

FRAGE_TYPEN = ("kurztext", "langtext", "auswahl", "sterne", "skala", "datum", "zahl", "raster")
ALLE_TYPEN = FRAGE_TYPEN + ("text", "bild", "video", "seite")

MAX_EXPORT = 11 * 1024 * 1024
EXPORT_RE = re.compile(r"^[a-f0-9]{32}$")
EXPORT_HALTEN = 900           # Sekunden, danach wird eine Export-Datei gelöscht


@dataclass
class Einstellungen:
    """What the former Pyscript had as fixed constants; now set by the integration."""
    basis: str                      # Home Assistant configuration folder
    vorlage: str                    # page template shipped with the integration
    webhook_id: str
    basis_url: str = ""             # public address (absolute links for link previews)
    zeitzone: str = "UTC"
    sprache: str = "en"             # language of the public pages
    benachrichtigung: dict = field(default_factory=dict)  # key in the survey -> notify service
    export_ordner: str = ""


def _export_name(name):
    """Dateiname prüfen und vereinfachen (nur .pdf/.jpg, ohne Pfadzeichen)."""
    if not isinstance(name, str):
        return None
    name = name.strip()
    endung = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if endung not in ("pdf", "jpg"):
        return None
    stamm = name[: -(len(endung) + 1)]
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("Ä", "Ae"), ("Ö", "Oe"), ("Ü", "Ue"), ("ß", "ss"), ("–", "-"), ("—", "-")):
        stamm = stamm.replace(a, b)
    stamm = re.sub(r"[^A-Za-z0-9 ._()-]+", "_", stamm)
    stamm = re.sub(r"\s+", " ", stamm).strip(" ._") or "Umfrage"
    return stamm[:100] + "." + endung


def _export_schreiben(export_ordner, name, daten_b64):
    """Hochgeladene Datei prüfen und in einem Zufallsordner unter /media ablegen."""
    try:
        roh = base64.b64decode(daten_b64, validate=True)
    except Exception:
        return "Daten beschädigt"
    if not roh:
        return "Datei leer"
    if len(roh) > MAX_EXPORT:
        return "Datei zu groß"
    if name.endswith(".pdf") and not roh.startswith(b"%PDF-"):
        return "Keine PDF-Datei"
    if name.endswith(".jpg") and not roh.startswith(b"\xff\xd8"):
        return "Keine JPG-Datei"
    teil = secrets.token_hex(16)
    ordner = export_ordner + "/" + teil
    os.makedirs(ordner, exist_ok=True)
    pfad = ordner + "/" + name
    with open(pfad + ".tmp", "wb") as f:
        f.write(roh)
    os.replace(pfad + ".tmp", pfad)
    return "/" + teil + "/" + name


def _export_aufraeumen(export_ordner):
    """Exporte nach EXPORT_HALTEN Sekunden löschen."""
    try:
        eintraege = os.listdir(export_ordner)
    except FileNotFoundError:
        return
    jetzt = time.time()
    for n in eintraege:
        p = export_ordner + "/" + n
        try:
            if os.path.isdir(p) and re.match(r"^[a-f0-9]{32}$", n) and jetzt - os.path.getmtime(p) > EXPORT_HALTEN:
                shutil.rmtree(p, ignore_errors=True)
        except Exception:
            pass


_SPERRE = threading.Lock()


def kern(cfg: Einstellungen, aktion, a):
    with _SPERRE:
        return _kern_ohne_sperre(cfg, aktion, a)


def _kern_ohne_sperre(cfg, aktion, a):
    import datetime
    from zoneinfo import ZoneInfo

    BASIS = cfg.basis
    BASIS_URL = cfg.basis_url
    BENACHRICHTIGUNG = cfg.benachrichtigung
    WEBHOOK_ID = cfg.webhook_id
    tz = ZoneInfo(cfg.zeitzone)
    ordner = BASIS + "/umfragen"
    www = BASIS + "/www/umfragen"
    medien_basis = www + "/medien"
    vorlage = cfg.vorlage

    id_re = re.compile(r"^[a-f0-9]{12}$")
    tok_re = re.compile(r"^[a-f0-9]{20}$")
    kid_re = re.compile(r"^[a-z0-9]{1,24}$")

    def jetzt():
        return datetime.datetime.now(tz).isoformat(timespec="seconds")

    def fehler(text):
        return {"erfolg": False, "fehler": text}

    def u_pfad(uid):
        return ordner + "/" + uid

    def lesen(uid):
        try:
            with open(u_pfad(uid) + "/umfrage.json", "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return None

    def schreiben_json(pfad, daten):
        os.makedirs(os.path.dirname(pfad), exist_ok=True)
        tmp = pfad + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(daten, f, ensure_ascii=False, indent=1)
        os.replace(tmp, pfad)

    def speichern(u):
        # rev zählt jede Änderung hoch (für die Konflikterkennung im Editor)
        u["rev"] = int(u.get("rev") or 0) + 1
        schreiben_json(u_pfad(u["id"]) + "/umfrage.json", u)

    def antworten_lesen(uid, datei="antworten.jsonl"):
        liste = []
        try:
            with open(u_pfad(uid) + "/" + datei, "r", encoding="utf-8") as f:
                for zeile in f:
                    zeile = zeile.strip()
                    if zeile:
                        try:
                            liste.append(json.loads(zeile))
                        except Exception:
                            pass
        except FileNotFoundError:
            pass
        return liste

    def antworten_zahl(uid, datei="antworten.jsonl"):
        try:
            with open(u_pfad(uid) + "/" + datei, "rb") as f:
                return sum(1 for z in f if z.strip())
        except FileNotFoundError:
            return 0

    def antworten_schreiben(uid, liste, datei="antworten.jsonl"):
        pfad = u_pfad(uid) + "/" + datei
        if not liste:
            if os.path.exists(pfad):
                os.remove(pfad)
            return
        with open(pfad + ".tmp", "w", encoding="utf-8") as f:
            for x in liste:
                f.write(json.dumps(x, ensure_ascii=False) + "\n")
        os.replace(pfad + ".tmp", pfad)

    PK = "antworten_papierkorb.jsonl"

    def schutz_dateien_weg(u):
        if not os.path.isdir(www):
            return
        for name in os.listdir(www):
            if name.startswith(u["token"] + "-") and name.endswith(".json"):
                os.remove(www + "/" + name)

    def html_weg(u):
        # alle öffentlichen Dateien der Umfrage (Seite, Daten, geschützte Daten)
        for endung in (".html", ".json"):
            p = www + "/" + u["token"] + endung
            if os.path.exists(p):
                os.remove(p)
        schutz_dateien_weg(u)

    def endgueltig(u):
        html_weg(u)
        mo = medien_basis + "/" + u["medien"]
        if os.path.isdir(mo):
            shutil.rmtree(mo)
        shutil.rmtree(u_pfad(u["id"]))

    def frist_vorbei(d):
        frist = (d or {}).get("frist") or ""
        if not frist:
            return False
        try:
            f = datetime.datetime.fromisoformat(frist)
            if f.tzinfo is None:
                f = f.replace(tzinfo=tz)
            return datetime.datetime.now(tz) >= f + datetime.timedelta(minutes=1)
        except Exception:
            return False

    def eff_status(u):
        if u.get("status") == "aktiv" and frist_vorbei(u.get("veroeffentlicht")):
            return "geschlossen"
        return u.get("status", "entwurf")

    def s(x, n):
        return x[:n] if isinstance(x, str) else ""

    # ---------- Definition bereinigen (nur bekannte Felder, Längen begrenzen) ----------
    def bereinigen(d):
        if not isinstance(d, dict):
            return None
        farbe = d.get("farbe") if isinstance(d.get("farbe"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", d.get("farbe")) else "#009AC7"
        frist = d.get("frist") if isinstance(d.get("frist"), str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d", d.get("frist") or "") else ""
        kopf = d.get("kopfbild") if isinstance(d.get("kopfbild"), str) and d.get("kopfbild").startswith("/local/umfragen/medien/") else ""
        def symbol_url(x):
            return x if isinstance(x, str) and re.fullmatch(r"/local/umfragen/medien/[a-f0-9]+/[A-Za-z0-9_.-]+\.png", x) else ""
        ben = d.get("benachrichtigung") if isinstance(d.get("benachrichtigung"), list) else []
        aus = {
            "titel": s(d.get("titel"), 200) or "Neue Umfrage",
            "beschreibung": s(d.get("beschreibung"), 5000),
            "farbe": farbe.upper(),
            "kopfbild": kopf,
            "frist": frist,
            "danke": s(d.get("danke"), 2000),
            "datenschutz": s(d.get("datenschutz"), 3000),
            "passwort": (d.get("passwort") or "").strip()[:100] if isinstance(d.get("passwort"), str) else "",
            "benachrichtigung": [x for x in BENACHRICHTIGUNG if x in ben],
            "max_antworten": ganzzahl(d.get("max_antworten"), 0, 100000),
            "plaetze_anzeigen": bool(d.get("plaetze_anzeigen", True)),
            "einmal": bool(d.get("einmal")),
            "symbol_art": d.get("symbol_art") if d.get("symbol_art") in SYMBOL_ARTEN else "standard",
            "symbol_emoji": s(d.get("symbol_emoji"), 16).strip(),
            "symbol_flaeche": bool(d.get("symbol_flaeche", True)),
            "symbol_bild": symbol_url(d.get("symbol_bild")),     # Emoji als PNG (von der Karte erzeugt)
            "symbol_eigen": symbol_url(d.get("symbol_eigen")),   # eigenes Bild, quadratisch zugeschnitten
            "symbol_sig": s(d.get("symbol_sig"), 200),
            "karten": [],
        }
        ids = set()
        auswahl_optionen = {}   # frühere Auswahlfragen (für Bedingungen)
        for k in (d.get("karten") or [])[:300]:
            if not isinstance(k, dict):
                continue
            typ = k.get("typ")
            kid = k.get("id")
            if typ not in ALLE_TYPEN:
                continue
            if not isinstance(kid, str) or not kid_re.match(kid) or kid in ids:
                continue
            ids.add(kid)
            n = {"id": kid, "typ": typ, "titel": s(k.get("titel"), 500), "text": s(k.get("text"), 5000)}
            if typ in FRAGE_TYPEN:
                n["pflicht"] = bool(k.get("pflicht"))
            if typ in ("bild", "video"):
                url = k.get("url") if isinstance(k.get("url"), str) else ""
                if typ == "video" and k.get("quelle") == "youtube":
                    m = re.search(r"(?:youtu\.be/|v=|embed/|shorts/)([A-Za-z0-9_-]{11})", url)
                    n["quelle"] = "youtube"
                    n["url"] = m.group(1) if m else ""
                else:
                    if typ == "video":
                        n["quelle"] = "upload"
                    n["url"] = url if url.startswith("/local/umfragen/medien/") else ""
            if typ == "auswahl":
                n["mehrfach"] = bool(k.get("mehrfach"))
                n["sonstiges"] = bool(k.get("sonstiges"))
                n["kontingent"] = bool(k.get("kontingent"))
                n["optionen"] = liste_bereinigen(k.get("optionen"), 200, mit_max=n["kontingent"])
            if typ == "skala":
                try:
                    von = int(k.get("von", 1))
                    bis = int(k.get("bis", 10))
                except Exception:
                    von, bis = 1, 10
                von = 0 if von == 0 else 1
                bis = max(von + 1, min(10, bis))
                n["von"], n["bis"] = von, bis
                n["links"] = s(k.get("links"), 100)
                n["rechts"] = s(k.get("rechts"), 100)
            if typ == "datum":
                n["art"] = k.get("art") if k.get("art") in ("datum", "zeit", "datumzeit") else "datum"
            if typ == "zahl":
                n["min"] = zahl_oder_none(k.get("min"))
                n["max"] = zahl_oder_none(k.get("max"))
                if n["min"] is not None and n["max"] is not None and n["max"] < n["min"]:
                    n["min"], n["max"] = n["max"], n["min"]
                n["ganz"] = bool(k.get("ganz", True))
                n["einheit"] = s(k.get("einheit"), 20)
            if typ == "raster":
                n["zeilen"] = liste_bereinigen(k.get("zeilen"), 50)
                n["spalten"] = liste_bereinigen(k.get("spalten"), 12)
            # Bedingung: nur zeigen, wenn eine frühere Auswahlfrage eine der Optionen hat
            b = k.get("bedingung")
            if isinstance(b, dict) and b.get("frage") in auswahl_optionen:
                erlaubt = auswahl_optionen[b["frage"]]
                opts = [o for o in (b.get("optionen") or []) if isinstance(o, str) and o in erlaubt]
                if opts:
                    n["bedingung"] = {"frage": b["frage"], "optionen": list(dict.fromkeys(opts))}
            if typ == "auswahl":
                auswahl_optionen[kid] = {o["id"] for o in n["optionen"]} | ({"_s"} if n["sonstiges"] else set())
            aus["karten"].append(n)
        return aus

    def ganzzahl(x, lo, hi):
        try:
            v = int(x)
        except Exception:
            return 0
        return max(lo, min(hi, v))

    def zahl_oder_none(x):
        if isinstance(x, bool) or x is None or x == "":
            return None
        try:
            v = float(x)
        except Exception:
            return None
        if v != v or v in (float("inf"), float("-inf")):
            return None
        return int(v) if v == int(v) else v

    def liste_bereinigen(liste, maximal, mit_max=False):
        aus, gesehen = [], set()
        for o in (liste or [])[:maximal]:
            if isinstance(o, dict) and isinstance(o.get("id"), str) and kid_re.match(o["id"]) and o["id"] not in gesehen:
                gesehen.add(o["id"])
                e = {"id": o["id"], "text": s(o.get("text"), 500)}
                if mit_max:
                    e["max"] = ganzzahl(o.get("max"), 0, 100000)
                aus.append(e)
        return aus

    def archiv_ergaenzen(u, d):
        arch = u.setdefault("fragen_archiv", {})
        for k in d.get("karten", []):
            if k["typ"] in FRAGE_TYPEN:
                e = arch.setdefault(k["id"], {"optionen": {}})
                e["titel"] = k.get("titel") or e.get("titel") or ""
                e["typ"] = k["typ"]
                if k["typ"] == "auswahl":
                    for o in k.get("optionen", []):
                        e["optionen"][o["id"]] = o["text"]
                if k["typ"] == "raster":
                    e.setdefault("zeilen", {}).update({o["id"]: o["text"] for o in k.get("zeilen", [])})
                    e.setdefault("spalten", {}).update({o["id"]: o["text"] for o in k.get("spalten", [])})

    def hat_limits(d):
        if not d:
            return False
        if d.get("max_antworten"):
            return True
        return any(k["typ"] == "auswahl" and k.get("kontingent") and any(o.get("max") for o in k["optionen"]) for k in d.get("karten", []))

    def zaehlen(uid):
        # Anzahl aktiver Antworten und gewählte Optionen je Auswahlfrage
        liste = antworten_lesen(uid)
        opt = {}
        for x in liste:
            for kid, w in (x.get("a") or {}).items():
                if isinstance(w, dict) and isinstance(w.get("o"), list):
                    z = opt.setdefault(kid, {})
                    for o in w["o"]:
                        z[o] = z.get(o, 0) + 1
        return len(liste), opt

    # ---------- eigene Kurzlinks: /config/umfragen/links.json ----------
    links_pfad = ordner + "/links.json"
    klicks_pfad = ordner + "/kurzlink_klicks.json"   # schreibt die Integration umfrage_kurzlink

    def links_lesen():
        try:
            with open(links_pfad, "r", encoding="utf-8") as f:
                x = json.load(f)
            return x if isinstance(x, dict) and isinstance(x.get("links"), dict) else {"links": {}}
        except Exception:
            return {"links": {}}

    def klicks_lesen():
        try:
            with open(klicks_pfad, "r", encoding="utf-8") as f:
                x = json.load(f)
            return x if isinstance(x, dict) else {}
        except Exception:
            return {}

    def belegte_codes():
        belegt = set()
        for name in os.listdir(ordner):
            if id_re.match(name):
                x = lesen(name)
                if x and x.get("kurz"):
                    belegt.add(x["kurz"])
        belegt |= set(links_lesen()["links"].keys())   # auch Links im Papierkorb bleiben reserviert
        return belegt

    def ziel_pruefen(ziel):
        ziel = (ziel or "").strip() if isinstance(ziel, str) else ""
        if not ziel:
            return None, "Bitte eine Adresse eingeben."
        if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", ziel):
            ziel = "https://" + ziel
        if len(ziel) > 2000 or re.search(r"[\s<>\"]", ziel):
            return None, "Die Adresse ist ungültig."
        try:
            t = urlsplit(ziel)
        except Exception:
            return None, "Die Adresse ist ungültig."
        if t.scheme.lower() not in ("http", "https"):
            return None, "Nur Adressen mit http:// oder https:// sind erlaubt."
        if not t.hostname or "." not in t.hostname:
            return None, "Die Adresse ist ungültig."
        return ziel, None

    def neuer_kurzcode():
        belegt = belegte_codes()
        while True:
            code = [secrets.choice(KURZ_ZEICHEN + KURZ_ZIFFERN) for _ in range(4)]
            code[secrets.randbelow(4)] = secrets.choice(KURZ_ZIFFERN)
            code = "".join(code)
            if code not in belegt:
                return code

    def kurzlinks_neu():
        # /config/umfragen/kurzlinks.json: Kurzcode -> Token aller erreichbaren Umfragen
        tab = {}
        for name in os.listdir(ordner):
            if id_re.match(name):
                x = lesen(name)
                if x and x.get("kurz") and x.get("veroeffentlicht") and x.get("ablage") != "papierkorb":
                    tab[x["kurz"]] = x["token"]
        # eigene Links: Code -> Ziel-Adresse (nur aktive, nicht im Papierkorb)
        for code, l in links_lesen()["links"].items():
            if l.get("aktiv", True) and not l.get("geloescht") and code not in tab:
                if l.get("passwort"):
                    # Passwortschutz: die Integration bekommt nur einen Hash (Klartext bleibt in links.json)
                    tab[code] = {"z": l["ziel"], "p": hashlib.sha256(("kurzlink:" + code + ":" + l["passwort"]).encode("utf-8")).hexdigest()}
                else:
                    tab[code] = l["ziel"]
        schreiben_json(ordner + "/kurzlinks.json", tab)

    def medien_urls(d):
        urls = set()
        if not d:
            return urls
        if d.get("kopfbild"):
            urls.add(d["kopfbild"])
        for feld in ("symbol_bild", "symbol_eigen"):
            if d.get(feld):
                urls.add(d[feld])
        for k in d.get("karten", []):
            if k["typ"] in ("bild", "video") and k.get("url", "").startswith("/local/"):
                urls.add(k["url"])
        return urls

    def medien_aufraeumen(u):
        mo = medien_basis + "/" + u["medien"]
        if not os.path.isdir(mo):
            return 0
        genutzt = medien_urls(u.get("entwurf")) | medien_urls(u.get("veroeffentlicht")) | medien_urls(u.get("entwurf_verworfen"))
        prefix = "/local/umfragen/medien/" + u["medien"] + "/"
        weg = 0
        grenze_zeit = time.time() - 15 * 60
        for name in os.listdir(mo):
            if prefix + name not in genutzt:
                try:
                    if os.path.getmtime(mo + "/" + name) > grenze_zeit:
                        continue
                    os.remove(mo + "/" + name)
                    weg += 1
                except Exception:
                    pass
        return weg

    def pw_schluessel(token, passwort):
        # Gleiche Ableitung wie im Browser (PBKDF2-SHA256, Salz = Token)
        return hashlib.pbkdf2_hmac("sha256", passwort.encode("utf-8"), ("umfrage:" + token).encode("utf-8"), PW_RUNDEN, 16).hex()

    def datei_schreiben(ziel, inhalt):
        tmp = ziel + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(inhalt)
        os.replace(tmp, ziel)

    # ---------- Symbol (Favicon) und Vorschau beim Teilen ----------
    def png_kodieren(breite, hoehe, zeilen):
        # zeilen: Liste von bytes (RGBA je Pixel); ohne Zusatzbibliothek
        roh = b"".join(b"\x00" + z for z in zeilen)
        def block(art, inhalt):
            return struct.pack(">I", len(inhalt)) + art + inhalt + struct.pack(">I", zlib.crc32(art + inhalt) & 0xffffffff)
        return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR", struct.pack(">IIBBBBB", breite, hoehe, 8, 6, 0, 0, 0))
                + block(b"IDAT", zlib.compress(roh, 9)) + block(b"IEND", b""))

    def hell_genug(farbe):
        # True = Weiß hebt sich ausreichend ab (Kontrastverhältnis nach WCAG mindestens 2:1)
        def kanal(c):
            c = c / 255
            return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        r, g, b = (int(farbe[i:i + 2], 16) for i in (1, 3, 5))
        L = 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b)
        return 1.05 / (L + 0.05) >= 2.0

    def standard_symbol(farbe):
        # Klemmbrett mit Haken, weiß auf abgerundetem Quadrat in der Umfragefarbe (180 px, auch für iPhone)
        farbe = farbe.upper() if re.fullmatch(r"#[0-9A-Fa-f]{6}", farbe or "") else "#009AC7"
        name = "standard-" + farbe[1:] + "-1.png"
        ziel = www + "/symbole/" + name
        url = "/local/umfragen/symbole/" + name
        if os.path.exists(ziel):
            return url
        G, SS = 180, 3
        cr, cg, cb = int(farbe[1:3], 16), int(farbe[3:5], 16), int(farbe[5:7], 16)
        # Klemmbrett weiß – bei zu hellen Farben (Kontrast zu Weiß unter 2:1) dunkel
        vr, vg, vb = (255, 255, 255) if hell_genug(farbe) else (20, 20, 20)

        def in_rund(x, y, x0, y0, x1, y1, r):
            if x < x0 or x > x1 or y < y0 or y > y1:
                return False
            dx = max(x0 + r - x, 0, x - (x1 - r))
            dy = max(y0 + r - y, 0, y - (y1 - r))
            return dx * dx + dy * dy <= r * r

        def strich(x, y, ax, ay, bx, by, b):
            vx, vy = bx - ax, by - ay
            t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)))
            px, py = ax + t * vx - x, ay + t * vy - y
            return px * px + py * py <= b * b

        def wo(x, y):
            # 0 = durchsichtig, 1 = Farbe, 2 = weiß
            if not in_rund(x, y, 0, 0, G, G, 40):
                return 0
            if strich(x, y, 64, 100, 83, 119, 7) or strich(x, y, 83, 119, 117, 83, 7):
                return 1
            if in_rund(x, y, 70, 30, 110, 54, 7):
                return 2
            if in_rund(x, y, 63, 23, 117, 61, 11):
                return 1
            if in_rund(x, y, 44, 40, 136, 156, 13):
                return 2
            return 1

        zeilen = []
        n = SS * SS
        for py in range(G):
            z = bytearray()
            for px in range(G):
                anz = [0, 0, 0]
                for sy in range(SS):
                    for sx in range(SS):
                        anz[wo(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS)] += 1
                deckend = anz[1] + anz[2]
                if not deckend:
                    z += b"\x00\x00\x00\x00"
                    continue
                w = anz[2]
                z += bytes((round((cr * anz[1] + vr * w) / deckend), round((cg * anz[1] + vg * w) / deckend),
                            round((cb * anz[1] + vb * w) / deckend), round(255 * deckend / n)))
            zeilen.append(bytes(z))
        os.makedirs(www + "/symbole", exist_ok=True)
        with open(ziel + ".tmp", "wb") as f:
            f.write(png_kodieren(G, G, zeilen))
        os.replace(ziel + ".tmp", ziel)
        return url

    def attr(x):
        return str(x).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")

    def kurztext(text, n=200):
        t = re.sub(r"\*\*(.+?)\*\*", r"\1", text or "")
        t = re.sub(r"(^|[\s(])_(.+?)_(?=[\s).,!?]|$)", r"\1\2", t)
        t = re.sub(r"\s+", " ", t).strip()
        return t if len(t) <= n else t[:n - 1].rstrip() + "…"

    def kopf_angaben(u, d, geschuetzt):
        # Symbol + Open-Graph-Angaben für den <head> der öffentlichen Seite
        if d.get("symbol_art") == "emoji" and d.get("symbol_bild"):
            symbol = d["symbol_bild"]
        elif d.get("symbol_art") == "bild" and d.get("symbol_eigen"):
            symbol = d["symbol_eigen"]
        else:
            symbol = standard_symbol(d.get("farbe"))
        beschr = "" if geschuetzt else kurztext(d.get("beschreibung"))
        bild = d.get("kopfbild") or symbol
        zeilen = [
            '<link rel="icon" type="image/png" sizes="180x180" href="%s">' % attr(symbol),
            '<link rel="apple-touch-icon" href="%s">' % attr(symbol),
            '<meta name="theme-color" content="%s">' % attr(d.get("farbe") or "#009AC7"),
            '<meta property="og:type" content="website">',
            '<meta property="og:title" content="%s">' % attr(d.get("titel") or "Umfrage"),
            '<meta property="og:url" content="%s">' % attr(BASIS_URL + ("/" + u["kurz"] if u.get("kurz") else "/local/umfragen/" + u["token"] + ".html")),
            '<meta property="og:image" content="%s">' % attr(BASIS_URL + bild),
            '<meta name="twitter:card" content="%s">' % ("summary_large_image" if d.get("kopfbild") else "summary"),
        ]
        if beschr:
            zeilen += ['<meta property="og:description" content="%s">' % attr(beschr),
                       '<meta name="description" content="%s">' % attr(beschr)]
        return "\n".join(zeilen)

    def seite_schreiben(u):
        # Schreibt die öffentliche Seite (Hülle) und die Daten dazu:
        #   <token>.html          Seite (vom Browser bis 31 Tage gecacht, holt Daten daher frisch)
        #   <token>.json          öffentliche Daten (ohne Fragen, wenn passwortgeschützt)
        #   <token>-<schlüssel>.json  Fragen einer passwortgeschützten Umfrage
        d = u.get("veroeffentlicht")
        if not d:
            return None
        if not u.get("kurz"):
            u["kurz"] = neuer_kurzcode()
            speichern(u)
        st = eff_status(u)
        pw = d.get("passwort") or ""
        karten = json.loads(json.dumps(d["karten"])) if st == "aktiv" else []
        plaetze = None
        voll = False
        if hat_limits(d):
            anzahl, opt = zaehlen(u["id"])
            for k in karten:
                if k["typ"] == "auswahl" and k.get("kontingent"):
                    for o in k["optionen"]:
                        if o.get("max"):
                            o["rest"] = max(0, o["max"] - opt.get(k["id"], {}).get(o["id"], 0))
            if d.get("max_antworten"):
                rest = max(0, d["max_antworten"] - anzahl)
                voll = rest == 0
                plaetze = {"max": d["max_antworten"], "rest": rest, "anzeigen": d.get("plaetze_anzeigen", True)}
        inhalt = {"beschreibung": d["beschreibung"], "danke": d["danke"], "karten": karten}
        oeffentlich = {
            "token": u["token"],
            "webhook": "/api/webhook/" + WEBHOOK_ID,
            "status": st,
            "titel": d["titel"],
            "farbe": d["farbe"],
            "kopfbild": d["kopfbild"],
            "frist": d["frist"],
            "datenschutz": d["datenschutz"],
            "geschuetzt": bool(pw),
            "einmal": bool(d.get("einmal")),
            "voll": voll,
            "plaetze": plaetze,
            "sprache": cfg.sprache,
        }
        if pw:
            oeffentlich.update({"beschreibung": "", "danke": "", "karten": [], "runden": PW_RUNDEN})
        else:
            oeffentlich.update(inhalt)
        with open(vorlage, "r", encoding="utf-8") as f:
            html = f.read()
        marke = "/*UMFRAGE_DATEN*/null"
        if marke not in html:
            return "Vorlage ohne Markierung"
        js = json.dumps(oeffentlich, ensure_ascii=False).replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        titel = d["titel"].replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
        html = html.replace(marke, js, 1).replace("{{TITEL}}", titel)
        if "<!--UMFRAGE_KOPF-->" in html:
            html = html.replace("<!--UMFRAGE_KOPF-->", kopf_angaben(u, d, bool(pw)), 1)
        os.makedirs(www, exist_ok=True)
        schutz_dateien_weg(u)
        u.pop("passwort_schluessel", None)
        if pw:
            schluessel = pw_schluessel(u["token"], pw)
            u["passwort_schluessel"] = schluessel
            if st == "aktiv":
                datei_schreiben(www + "/" + u["token"] + "-" + schluessel + ".json", json.dumps(inhalt, ensure_ascii=False))
        datei_schreiben(www + "/" + u["token"] + ".json", json.dumps(oeffentlich, ensure_ascii=False))
        datei_schreiben(www + "/" + u["token"] + ".html", html)
        return None

    def plaetze_auffrischen(u):
        if u.get("veroeffentlicht") and u.get("ablage") != "papierkorb" and hat_limits(u["veroeffentlicht"]):
            seite_schreiben(u)

    def zusammenfassung(u):
        e = u.get("entwurf") or {}
        return {
            "id": u["id"],
            "titel": e.get("titel", ""),
            "status": eff_status(u),
            "status_gesetzt": u.get("status"),
            "token": u["token"],
            "pfad": "/local/umfragen/" + u["token"] + ".html",
            "frist": (u.get("veroeffentlicht") or e).get("frist", ""),
            "antworten": antworten_zahl(u["id"]),
            "erstellt": u.get("erstellt"),
            "geaendert": u.get("geaendert"),
            "rev": u.get("rev") or 0,
            "kurz": u.get("kurz") or "",
            "max_antworten": (u.get("veroeffentlicht") or e).get("max_antworten", 0),
            "voll": bool((u.get("veroeffentlicht") or {}).get("max_antworten")) and antworten_zahl(u["id"]) >= u["veroeffentlicht"]["max_antworten"],
            "benachrichtigung": e.get("benachrichtigung", []),
            "veroeffentlicht_am": u.get("veroeffentlicht_am"),
            "unveroeffentlicht": u.get("veroeffentlicht") is not None and u.get("entwurf") != u.get("veroeffentlicht"),
            "ablage": u.get("ablage") or "aktuell",
            "passwort": (u.get("veroeffentlicht") or e).get("passwort", ""),
            "passwort_entwurf": e.get("passwort", ""),
            "archiviert_am": u.get("archiviert_am"),
            "papierkorb_am": u.get("papierkorb_am"),
            "antworten_papierkorb": antworten_zahl(u["id"], PK),
        }

    # ------------------------------- Aktionen -------------------------------
    def aktion_ausfuehren(aktion, a):
        try:

            if aktion == "liste":
                os.makedirs(ordner, exist_ok=True)
                liste = []
                for name in os.listdir(ordner):
                    if id_re.match(name):
                        u = lesen(name)
                        if u:
                            liste.append(zusammenfassung(u))
                liste.sort(key=lambda x: x.get("geaendert") or "", reverse=True)
                return {"erfolg": True, "umfragen": liste, "vorlage_da": os.path.exists(vorlage)}

            if aktion == "seiten_erneuern":
                # Öffentliche Seiten aller veröffentlichten Umfragen neu schreiben (z. B. nach Vorlagen-Update)
                neu = 0
                for name in os.listdir(ordner):
                    if id_re.match(name):
                        x = lesen(name)
                        if x and x.get("veroeffentlicht") and x.get("ablage") != "papierkorb":
                            f = seite_schreiben(x)
                            if f:
                                return fehler(f)
                            speichern(x)
                            neu += 1
                return {"erfolg": True, "seiten": neu}

            if aktion.startswith("link"):
                d = a.get("daten") if isinstance(a.get("daten"), dict) else {}
                tab = links_lesen()
                L = tab["links"]
                klicks = klicks_lesen()

                def mit_klicks(code, x):
                    k = klicks.get(code) or {}
                    x = dict(x)
                    x["code"] = code
                    x["klicks"] = int(k.get("n") or 0)
                    x["zuletzt"] = k.get("zuletzt")
                    return x

                if aktion == "links_liste":
                    eigene = [mit_klicks(c, l) for c, l in L.items()]
                    eigene.sort(key=lambda x: x.get("erstellt") or "", reverse=True)
                    umfr = []
                    for name in os.listdir(ordner):
                        if id_re.match(name):
                            x = lesen(name)
                            if x and x.get("kurz"):
                                e = x.get("veroeffentlicht") or x.get("entwurf") or {}
                                umfr.append(mit_klicks(x["kurz"], {
                                    "id": x["id"], "titel": e.get("titel") or "Ohne Titel", "status": eff_status(x),
                                    "ablage": x.get("ablage") or "aktuell",
                                    "erreichbar": bool(x.get("veroeffentlicht")) and x.get("ablage") != "papierkorb",
                                    "geaendert": x.get("geaendert")}))
                    # erreichbare zuerst, darin die zuletzt geänderten oben
                    umfr.sort(key=lambda x: x.get("geaendert") or "", reverse=True)
                    umfr.sort(key=lambda x: (not x["erreichbar"], x["ablage"] != "aktuell"))
                    return {"erfolg": True, "eigene": eigene, "umfragen": umfr}

                if aktion == "link_neu":
                    if len(L) >= MAX_LINKS:
                        return fehler("Zu viele Kurzlinks (höchstens %d)." % MAX_LINKS)
                    ziel, f = ziel_pruefen(d.get("ziel"))
                    if f:
                        return fehler(f)
                    code = (d.get("code") or "").strip().lower() if isinstance(d.get("code"), str) else ""
                    if code:
                        if not WUNSCH_RE.match(code):
                            return fehler("Wunschname: 3–30 Zeichen, nur a–z, 0–9 und Bindestrich, mit mindestens einer Ziffer (z. B. kegeln26).")
                        if code in belegte_codes():
                            return fehler("Den Kurzlink /%s gibt es schon." % code)
                        if code in (a.get("panels") or []):
                            return fehler("/%s ist eine Seite von Home Assistant." % code)
                    else:
                        code = neuer_kurzcode()
                    L[code] = {"ziel": ziel, "titel": s(d.get("titel"), 200).strip(), "aktiv": True,
                               "passwort": s(d.get("passwort"), 100).strip(),
                               "erstellt": jetzt(), "geaendert": jetzt()}
                    schreiben_json(links_pfad, tab)
                    return {"erfolg": True, "link": mit_klicks(code, L[code])}

                code = d.get("code")
                if not isinstance(code, str) or code not in L:
                    return fehler("Kurzlink nicht gefunden")
                l = L[code]

                if aktion == "link_aendern":
                    if "ziel" in d:
                        ziel, f = ziel_pruefen(d.get("ziel"))
                        if f:
                            return fehler(f)
                        l["ziel"] = ziel
                    if "titel" in d:
                        l["titel"] = s(d.get("titel"), 200).strip()
                    if "aktiv" in d:
                        l["aktiv"] = bool(d.get("aktiv"))
                    if "passwort" in d:
                        l["passwort"] = s(d.get("passwort"), 100).strip()
                    l["geaendert"] = jetzt()
                elif aktion == "link_papierkorb":
                    l["geloescht"] = jetzt()
                elif aktion == "link_wiederherstellen":
                    l.pop("geloescht", None)
                elif aktion == "link_endgueltig":
                    if not l.get("geloescht"):
                        return fehler("Erst in den Papierkorb legen.")
                    del L[code]
                else:
                    return fehler("Unbekannte Aktion")
                schreiben_json(links_pfad, tab)
                return {"erfolg": True, "link": mit_klicks(code, l) if code in L else None}

            if aktion == "papierkorb_leeren":
                weg = 0
                for name in os.listdir(ordner):
                    if id_re.match(name):
                        x = lesen(name)
                        if x and x.get("ablage") == "papierkorb":
                            endgueltig(x)
                            weg += 1
                return {"erfolg": True, "geloescht": weg}

            if aktion == "quittung":
                # Öffentliche Quittung, damit die Seite sicher weiß, ob die Antwort gespeichert wurde.
                # Dateiname = Zufallswert des Absenders, Inhalt nur ok/Grund – keine Antwortdaten.
                qd = www + "/q"
                os.makedirs(qd, exist_ok=True)
                alt = time.time() - 3600
                for name in os.listdir(qd):
                    try:
                        if os.path.getmtime(qd + "/" + name) < alt:
                            os.remove(qd + "/" + name)
                    except Exception:
                        pass
                if len(os.listdir(qd)) < 5000:
                    datei_schreiben(qd + "/" + a["r"] + ".json", json.dumps({"ok": bool(a.get("ok")), "grund": a.get("grund", "")}))
                return {"erfolg": True}

            if aktion == "vorlage":
                # Seitenvorlage für die Vorschau im Baukasten (gleiche Darstellung wie öffentlich)
                with open(vorlage, "r", encoding="utf-8") as f:
                    return {"erfolg": True, "html": f.read()}

            uid = a.get("id")
            if aktion == "neu":
                uid = secrets.token_hex(6)
                u = {
                    "id": uid, "token": secrets.token_hex(10), "medien": secrets.token_hex(10),
                    "status": "entwurf", "erstellt": jetzt(), "geaendert": jetzt(),
                    "entwurf": bereinigen(a.get("daten") or {"titel": "Neue Umfrage"}),
                    "veroeffentlicht": None, "fragen_archiv": {}, "kurz": neuer_kurzcode(),
                }
                speichern(u)
                return {"erfolg": True, "id": uid, "umfrage": u, "info": zusammenfassung(u)}

            if aktion == "antwort":
                tok = a.get("token")
                if not isinstance(tok, str) or not tok_re.match(tok):
                    return fehler("token")
                u = None
                for name in os.listdir(ordner):
                    if id_re.match(name):
                        x = lesen(name)
                        if x and x.get("token") == tok:
                            u = x
                            break
                if not u or not u.get("veroeffentlicht"):
                    return {"erfolg": False, "fehler": "unbekannte Umfrage", "grund": "geschlossen"}
                d = u["veroeffentlicht"]
                if eff_status(u) != "aktiv" or u.get("ablage"):
                    return {"erfolg": False, "fehler": "Umfrage geschlossen", "grund": "geschlossen"}
                anzahl, opt_zahl = zaehlen(u["id"]) if hat_limits(d) else (antworten_zahl(u["id"]), {})
                if anzahl >= MAX_ANTWORTEN or (d.get("max_antworten") and anzahl >= d["max_antworten"]):
                    return {"erfolg": False, "fehler": "Höchstzahl erreicht", "grund": "voll"}
                if (d.get("passwort") or ""):
                    soll = u.get("passwort_schluessel") or pw_schluessel(u["token"], d["passwort"])
                    ist = a.get("schluessel") if isinstance(a.get("schluessel"), str) else ""
                    if not soll or not hmac.compare_digest(soll, ist):
                        return {"erfolg": False, "fehler": "Passwort falsch", "grund": "passwort"}
                werte = a.get("antworten")
                if not isinstance(werte, dict):
                    return fehler("antworten fehlen")
                sauber = {}
                sichtbar = {}
                for k in d["karten"]:
                    typ, kid = k["typ"], k["id"]
                    b = k.get("bedingung")
                    if b:
                        quelle = sauber.get(b["frage"])
                        sichtbar[kid] = sichtbar.get(b["frage"], True) and isinstance(quelle, dict) and any(o in b["optionen"] for o in quelle.get("o", []))
                    else:
                        sichtbar[kid] = True
                    if typ not in FRAGE_TYPEN or not sichtbar[kid]:
                        continue
                    w = werte.get(kid)
                    leer = True
                    if typ in ("kurztext", "langtext"):
                        if isinstance(w, str) and w.strip():
                            sauber[kid] = w.strip()[: MAX_KURZ if typ == "kurztext" else MAX_LANG]
                            leer = False
                    elif typ == "auswahl":
                        if isinstance(w, dict):
                            gueltig = {o["id"] for o in k["optionen"]}
                            if k.get("sonstiges"):
                                gueltig.add("_s")
                            o = [x for x in (w.get("o") or []) if isinstance(x, str) and x in gueltig]
                            o = list(dict.fromkeys(o))
                            if not k.get("mehrfach"):
                                o = o[:1]
                            st = w.get("s") if isinstance(w.get("s"), str) else ""
                            st = st.strip()[:MAX_SONST]
                            if "_s" in o and not st:
                                o.remove("_s")
                            if k.get("kontingent"):
                                for opt in k["optionen"]:
                                    if opt["id"] in o and opt.get("max") and opt_zahl.get(kid, {}).get(opt["id"], 0) >= opt["max"]:
                                        return {"erfolg": False, "fehler": "Option ausgebucht: " + opt["id"], "grund": "option_voll"}
                            if o:
                                sauber[kid] = {"o": o}
                                if "_s" in o:
                                    sauber[kid]["s"] = st
                                leer = False
                    elif typ in ("sterne", "skala"):
                        lo, hi = (1, 5) if typ == "sterne" else (k["von"], k["bis"])
                        if isinstance(w, (int, float)) and not isinstance(w, bool) and int(w) == w and lo <= int(w) <= hi:
                            sauber[kid] = int(w)
                            leer = False
                    elif typ == "datum":
                        muster = {"datum": r"\d{4}-\d\d-\d\d", "zeit": r"\d\d:\d\d", "datumzeit": r"\d{4}-\d\d-\d\dT\d\d:\d\d"}[k["art"]]
                        if isinstance(w, str) and re.fullmatch(muster, w):
                            sauber[kid] = w
                            leer = False
                    elif typ == "zahl":
                        if isinstance(w, (int, float)) and not isinstance(w, bool) and w == w and abs(w) < 1e12:
                            ok_zahl = (not k.get("ganz") or int(w) == w) and (k.get("min") is None or w >= k["min"]) and (k.get("max") is None or w <= k["max"])
                            if ok_zahl:
                                sauber[kid] = int(w) if int(w) == w else w
                                leer = False
                    elif typ == "raster":
                        if isinstance(w, dict):
                            zeilen = {z["id"] for z in k["zeilen"]}
                            spalten = {sp["id"] for sp in k["spalten"]}
                            r = {z: sp for z, sp in w.items() if z in zeilen and sp in spalten}
                            if r:
                                sauber[kid] = r
                                leer = len(r) < len(zeilen) and k.get("pflicht")
                    if leer and k.get("pflicht"):
                        return {"erfolg": False, "fehler": "Pflichtfrage fehlt: " + kid, "grund": "pflicht"}
                if not sauber:
                    return fehler("leer")
                eintrag = {"id": secrets.token_hex(6), "zeit": jetzt(), "a": sauber}
                os.makedirs(u_pfad(u["id"]), exist_ok=True)
                with open(u_pfad(u["id"]) + "/antworten.jsonl", "a", encoding="utf-8") as f:
                    f.write(json.dumps(eintrag, ensure_ascii=False) + "\n")
                if hat_limits(d):
                    seite_schreiben(u)      # Restplätze aktualisieren / bei voll schließen
                # Infos für die Benachrichtigung (Ziele aus dem Entwurf: gilt sofort, ist nicht öffentlich)
                name = ""
                for k in d["karten"]:
                    if k["typ"] == "kurztext" and isinstance(sauber.get(k["id"]), str):
                        name = sauber[k["id"]]
                        break
                neu_anzahl = anzahl + 1
                return {"erfolg": True, "id": u["id"], "titel": d["titel"], "anzahl": neu_anzahl, "name": name[:60],
                        "benachrichtigung": [BENACHRICHTIGUNG[x] for x in (u.get("entwurf") or {}).get("benachrichtigung", []) if x in BENACHRICHTIGUNG],
                        "rest": (d["max_antworten"] - neu_anzahl) if d.get("max_antworten") else None}

            if not isinstance(uid, str) or not id_re.match(uid):
                return fehler("Ungültige ID")
            u = lesen(uid)
            if not u:
                return fehler("Umfrage nicht gefunden")

            if aktion == "lesen":
                return {"erfolg": True, "umfrage": u, "info": zusammenfassung(u)}

            if aktion in ("duplizieren",) and u.get("ablage") == "papierkorb":
                return fehler("Die Umfrage liegt im Papierkorb – erst wiederherstellen.")
            if aktion in ("speichern", "baukasten", "veroeffentlichen", "status", "hochladen", "verwerfen", "verwerfen_rueckgaengig") and u.get("ablage"):
                return fehler("Die Umfrage liegt im %s – erst wiederherstellen." % ("Archiv" if u["ablage"] == "archiv" else "Papierkorb"))

            basis = a.get("basis")
            if aktion in ("speichern", "baukasten") and basis is not None and str(basis) != str(u.get("rev") or 0):
                return {"erfolg": False, "fehler": "Die Umfrage wurde inzwischen an anderer Stelle geändert.", "konflikt": True}

            if aktion == "speichern":
                d = bereinigen(a.get("daten"))
                if d is None:
                    return fehler("daten fehlen")
                u["entwurf"] = d
                u["geaendert"] = jetzt()
                u.pop("entwurf_verworfen", None)   # nach neuer Bearbeitung kein „Rückgängig“ des Zurücksetzens mehr
                archiv_ergaenzen(u, d)
                speichern(u)
                medien_aufraeumen(u)
                return {"erfolg": True, "info": zusammenfassung(u), "entwurf": d}

            if aktion == "baukasten":
                # Einzelne Bausteine ändern (für die Steuerung durch Assistenten/Automationen).
                # aenderungen: Liste von Operationen, nacheinander auf den Entwurf angewendet.
                ops = a.get("aenderungen")
                if not isinstance(ops, list) or not ops:
                    return fehler("aenderungen fehlt (Liste)")
                d = json.loads(json.dumps(u["entwurf"]))
                ks = d["karten"]
                log_ = []

                def idx(kid):
                    for j, x in enumerate(ks):
                        if x["id"] == kid:
                            return j
                    return -1

                def optionen(liste):
                    aus = []
                    for o in liste or []:
                        if isinstance(o, str):
                            aus.append({"id": secrets.token_hex(4), "text": o})
                        elif isinstance(o, dict):
                            e = dict(o)
                            e["id"] = o.get("id") or secrets.token_hex(4)
                            e["text"] = o.get("text", "")
                            aus.append(e)
                    return aus

                def ziel_pos(op):
                    if op.get("nach"):
                        j = idx(op["nach"])
                        if j < 0:
                            raise ValueError("Karte '%s' für 'nach' nicht gefunden" % op["nach"])
                        return j + 1
                    if op.get("vor"):
                        j = idx(op["vor"])
                        if j < 0:
                            raise ValueError("Karte '%s' für 'vor' nicht gefunden" % op["vor"])
                        return j
                    p = op.get("position")
                    return len(ks) if p is None else max(0, min(len(ks), int(p)))

                for nr, op in enumerate(ops):
                    if not isinstance(op, dict):
                        return fehler("Operation %d ist kein Objekt" % nr)
                    art = op.get("op")
                    if art == "umfrage":
                        for feld, wert in (op.get("felder") or {}).items():
                            if feld in ("titel", "beschreibung", "farbe", "frist", "danke", "datenschutz", "kopfbild", "passwort",
                                        "benachrichtigung", "max_antworten", "plaetze_anzeigen", "einmal",
                                        "symbol_art", "symbol_emoji", "symbol_flaeche"):
                                d[feld] = wert
                        log_.append("Umfrage-Felder gesetzt")
                    elif art == "hinzufuegen":
                        k = dict(op.get("karte") or {})
                        if k.get("typ") not in ALLE_TYPEN:
                            return fehler("Operation %d: unbekannter Kartentyp" % nr)
                        k["id"] = k.get("id") or secrets.token_hex(4)
                        if idx(k["id"]) >= 0:
                            return fehler("Operation %d: ID '%s' gibt es schon" % (nr, k["id"]))
                        for feld in ("optionen", "zeilen", "spalten"):
                            if feld in k:
                                k[feld] = optionen(k.get(feld))
                        try:
                            ks.insert(ziel_pos(op), k)
                        except ValueError as exc:
                            return fehler("Operation %d: %s" % (nr, exc))
                        log_.append("Karte %s (%s) hinzugefügt" % (k["id"], k["typ"]))
                    elif art in ("aendern", "entfernen", "verschieben"):
                        j = idx(op.get("id"))
                        if j < 0:
                            return fehler("Operation %d: Karte '%s' nicht gefunden" % (nr, op.get("id")))
                        if art == "aendern":
                            felder = dict(op.get("felder") or {})
                            felder.pop("id", None)
                            felder.pop("typ", None)
                            for feld in ("optionen", "zeilen", "spalten"):
                                if feld in felder:
                                    felder[feld] = optionen(felder[feld])
                            ks[j].update(felder)
                            log_.append("Karte %s geändert" % op["id"])
                        elif art == "entfernen":
                            ks.pop(j)
                            log_.append("Karte %s entfernt" % op["id"])
                        else:
                            k = ks.pop(j)
                            try:
                                ks.insert(ziel_pos(op), k)
                            except ValueError as exc:
                                return fehler("Operation %d: %s" % (nr, exc))
                            log_.append("Karte %s verschoben" % op["id"])
                    else:
                        return fehler("Operation %d: unbekannte op '%s'" % (nr, art))
                sauber = bereinigen(d)
                verworfen = [k["id"] for k in ks if k.get("id") not in {x["id"] for x in sauber["karten"]}]
                u["entwurf"] = sauber
                u.pop("entwurf_verworfen", None)
                u["geaendert"] = jetzt()
                archiv_ergaenzen(u, sauber)
                speichern(u)
                erg = {"erfolg": True, "info": zusammenfassung(u), "entwurf": sauber, "protokoll": log_}
                if verworfen:
                    erg["warnung"] = "Ungültige Karten verworfen (ID muss a-z/0-9, max. 24 Zeichen sein): " + ", ".join(map(str, verworfen))
                return erg

            if aktion == "veroeffentlichen":
                if not os.path.exists(vorlage):
                    return fehler("Vorlage fehlt")
                if a.get("wieder_oeffnen") and u.get("status") == "geschlossen" and frist_vorbei(u["entwurf"]):
                    # nothing is changed: a survey whose deadline has passed cannot be opened again
                    return fehler("Die Frist ist abgelaufen – erst die Frist ändern.")
                u["veroeffentlicht"] = u["entwurf"]
                u["veroeffentlicht_am"] = jetzt()
                if u.get("status") == "entwurf" or (a.get("wieder_oeffnen") and u.get("status") == "geschlossen"):
                    u["status"] = "aktiv"
                archiv_ergaenzen(u, u["entwurf"])
                f = seite_schreiben(u)
                if f:
                    return fehler(f)
                speichern(u)
                medien_aufraeumen(u)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "verwerfen":
                # Entwurf auf die veröffentlichte Fassung zurücksetzen; der verworfene Entwurf
                # bleibt als entwurf_verworfen erhalten (für „Rückgängig“)
                if not u.get("veroeffentlicht"):
                    return fehler("Die Umfrage wurde noch nie veröffentlicht.")
                if u.get("entwurf") == u["veroeffentlicht"]:
                    return fehler("Es gibt keine unveröffentlichten Änderungen.")
                u["entwurf_verworfen"] = u.get("entwurf")
                u["entwurf"] = json.loads(json.dumps(u["veroeffentlicht"]))
                u["geaendert"] = jetzt()
                speichern(u)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "verwerfen_rueckgaengig":
                if not u.get("entwurf_verworfen"):
                    return fehler("Nichts zum Wiederherstellen.")
                u["entwurf"] = u.pop("entwurf_verworfen")
                u["geaendert"] = jetzt()
                speichern(u)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "status":
                neu = a.get("status")
                if neu not in ("aktiv", "geschlossen") or not u.get("veroeffentlicht"):
                    return fehler("Status nicht möglich")
                if neu == "aktiv" and frist_vorbei(u["veroeffentlicht"]):
                    return fehler("Die Frist ist abgelaufen – erst die Frist ändern und neu veröffentlichen.")
                u["status"] = neu
                u["geaendert"] = jetzt()
                speichern(u)
                f = seite_schreiben(u)
                if f:
                    return fehler(f)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "duplizieren":
                neu_id = secrets.token_hex(6)
                neu = {
                    "id": neu_id, "token": secrets.token_hex(10), "medien": secrets.token_hex(10),
                    "status": "entwurf", "erstellt": jetzt(), "geaendert": jetzt(),
                    "entwurf": json.loads(json.dumps(u["entwurf"])), "veroeffentlicht": None, "fragen_archiv": {},
                    "kurz": neuer_kurzcode(),
                }
                neu["entwurf"]["titel"] = (neu["entwurf"]["titel"] + " (Kopie)")[:200]
                alt_pre = "/local/umfragen/medien/" + u["medien"] + "/"
                neu_pre = "/local/umfragen/medien/" + neu["medien"] + "/"
                for url in medien_urls(neu["entwurf"]):
                    if url.startswith(alt_pre):
                        q = medien_basis + "/" + u["medien"] + "/" + url[len(alt_pre):]
                        if os.path.exists(q):
                            os.makedirs(medien_basis + "/" + neu["medien"], exist_ok=True)
                            shutil.copy2(q, medien_basis + "/" + neu["medien"] + "/" + url[len(alt_pre):])
                txt = json.dumps(neu["entwurf"], ensure_ascii=False).replace(alt_pre, neu_pre)
                neu["entwurf"] = json.loads(txt)
                speichern(neu)
                return {"erfolg": True, "id": neu_id, "info": zusammenfassung(neu)}

            if aktion == "ergebnisse":
                return {"erfolg": True, "info": zusammenfassung(u),
                        "definition": u.get("veroeffentlicht") or u.get("entwurf"),
                        "archiv": u.get("fragen_archiv", {}), "antworten": antworten_lesen(uid),
                        "papierkorb": antworten_lesen(uid, PK)}

            if aktion in ("antwort_loeschen", "ergebnisse_loeschen"):
                # Nie endgültig: Antworten wandern in den Papierkorb der Umfrage
                aid = a.get("antwort_id")
                liste = antworten_lesen(uid)
                if aktion == "antwort_loeschen":
                    weg = [x for x in liste if x.get("id") == aid]
                    if not weg:
                        return fehler("Antwort nicht gefunden")
                else:
                    weg = liste
                rest = [x for x in liste if x not in weg]
                stempel = jetzt()
                pk = antworten_lesen(uid, PK)
                for x in weg:
                    x["geloescht_am"] = stempel
                antworten_schreiben(uid, pk + weg, PK)
                antworten_schreiben(uid, rest)
                plaetze_auffrischen(u)
                return {"erfolg": True, "antworten": len(rest), "papierkorb": len(pk) + len(weg)}

            if aktion in ("antwort_wiederherstellen", "antwort_endgueltig"):
                # antwort_id = eine Antwort, ohne antwort_id = alle im Papierkorb
                aid = a.get("antwort_id")
                pk = antworten_lesen(uid, PK)
                treffer = [x for x in pk if not aid or x.get("id") == aid]
                if not treffer:
                    return fehler("Nichts im Papierkorb gefunden")
                rest = [x for x in pk if x not in treffer]
                if aktion == "antwort_wiederherstellen":
                    liste = antworten_lesen(uid)
                    for x in treffer:
                        x.pop("geloescht_am", None)
                    liste = sorted(liste + treffer, key=lambda x: x.get("zeit") or "")
                    antworten_schreiben(uid, liste)
                antworten_schreiben(uid, rest, PK)
                plaetze_auffrischen(u)
                return {"erfolg": True, "anzahl": len(treffer), "papierkorb": len(rest)}

            if aktion == "archivieren":
                if u.get("ablage") == "papierkorb":
                    return fehler("Die Umfrage liegt im Papierkorb")
                u["ablage"] = "archiv"
                u["archiviert_am"] = jetzt()
                if u.get("status") == "aktiv":
                    u["status"] = "geschlossen"
                speichern(u)
                if u.get("veroeffentlicht"):
                    f = seite_schreiben(u)
                    if f:
                        return fehler(f)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion in ("loeschen", "papierkorb"):
                # Nie direkt löschen: Umfrage wandert in den Papierkorb.
                # Öffentliche Seite verschwindet, Medien werden in den geschützten Ordner verschoben.
                if u.get("ablage") == "papierkorb":
                    return {"erfolg": True, "info": zusammenfassung(u)}
                u["vorherige_ablage"] = u.get("ablage")
                u["ablage"] = "papierkorb"
                u["papierkorb_am"] = jetzt()
                if u.get("status") == "aktiv":
                    u["status"] = "geschlossen"
                html_weg(u)
                mo = medien_basis + "/" + u["medien"]
                if os.path.isdir(mo):
                    ziel = u_pfad(uid) + "/medien_papierkorb"
                    if os.path.isdir(ziel):
                        shutil.rmtree(ziel)
                    shutil.move(mo, ziel)
                speichern(u)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "wiederherstellen":
                if u.get("ablage") == "papierkorb":
                    quelle = u_pfad(uid) + "/medien_papierkorb"
                    if os.path.isdir(quelle):
                        os.makedirs(medien_basis, exist_ok=True)
                        shutil.move(quelle, medien_basis + "/" + u["medien"])
                    u["ablage"] = u.pop("vorherige_ablage", None)
                    u.pop("papierkorb_am", None)
                elif u.get("ablage") == "archiv":
                    u["ablage"] = None
                    u.pop("archiviert_am", None)
                else:
                    return fehler("Umfrage ist weder im Archiv noch im Papierkorb")
                u["geaendert"] = jetzt()
                speichern(u)
                if u.get("veroeffentlicht"):
                    f = seite_schreiben(u)   # bleibt geschlossen, bis du sie wieder öffnest
                    if f:
                        return fehler(f)
                return {"erfolg": True, "info": zusammenfassung(u)}

            if aktion == "endgueltig_loeschen":
                if u.get("ablage") != "papierkorb":
                    return fehler("Endgültig löschen geht nur aus dem Papierkorb")
                endgueltig(u)
                return {"erfolg": True}

            if aktion == "hochladen":
                # Datei in Teilen (base64), damit auch größere Videos sicher ankommen
                hid = a.get("upload_id")
                if not isinstance(hid, str) or not re.fullmatch(r"[a-f0-9]{16}", hid):
                    return fehler("upload_id")
                endung = (a.get("endung") or "").lower()
                arten = {"jpg": "bild", "jpeg": "bild", "png": "bild", "webp": "bild", "gif": "bild",
                         "mp4": "video", "webm": "video", "mov": "video", "m4v": "video"}
                if endung not in arten:
                    return fehler("Dateityp nicht erlaubt")
                grenze = MAX_BILD if arten[endung] == "bild" else MAX_VIDEO
                teil = a.get("teil", 0)
                letzter = bool(a.get("letzter"))
                try:
                    daten = base64.b64decode(a.get("daten") or "", validate=True)
                except Exception:
                    return fehler("Daten beschädigt")
                tmpd = u_pfad(uid) + "/upload"
                os.makedirs(tmpd, exist_ok=True)
                if teil == 0:
                    alt = time.time() - 24 * 3600
                    for name in os.listdir(tmpd):
                        try:
                            if os.path.getmtime(tmpd + "/" + name) < alt:
                                os.remove(tmpd + "/" + name)
                        except Exception:
                            pass
                part = tmpd + "/" + hid + ".part"
                with open(part, "wb" if teil == 0 else "ab") as f:
                    f.write(daten)
                groesse = os.path.getsize(part)
                if groesse > grenze:
                    os.remove(part)
                    return fehler("Datei zu groß (max. %d MB)" % (grenze // (1024 * 1024)))
                if not letzter:
                    return {"erfolg": True, "groesse": groesse}
                mo = medien_basis + "/" + u["medien"]
                os.makedirs(mo, exist_ok=True)
                name = secrets.token_hex(8) + "." + ("jpg" if endung == "jpeg" else endung)
                shutil.move(part, mo + "/" + name)
                return {"erfolg": True, "url": "/local/umfragen/medien/" + u["medien"] + "/" + name, "groesse": groesse}

            return fehler("Unbekannte Aktion")
        except Exception as exc:
            return fehler(str(exc))

    ergebnis = aktion_ausfuehren(aktion, a)
    if aktion in ("veroeffentlichen", "status", "archivieren", "papierkorb", "loeschen", "wiederherstellen",
                  "endgueltig_loeschen", "papierkorb_leeren", "seiten_erneuern",
                  "link_neu", "link_aendern", "link_papierkorb", "link_wiederherstellen", "link_endgueltig") and ergebnis.get("erfolg"):
        try:
            kurzlinks_neu()
        except Exception as exc:
            ergebnis["warnung"] = "Kurzlinks: " + str(exc)
    return ergebnis
