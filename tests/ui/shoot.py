# ruff: noqa: E501 – test page HTML and sample data on long lines
"""UI check: the sidebar page and a public survey page in a fake Home Assistant.

A small local server runs the real core (core.kern) in a temporary folder; the page gets a fake
`hass` whose callWS() is forwarded to it. Screenshots are taken in German and English; JavaScript
errors and German text left in the English interface are reported (errors.json). Exit code 1 on
JavaScript errors.

    python tests/ui/shoot.py --out shots
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
COMPONENT = ROOT / "custom_components" / "survey_builder"

# core.py has no Home Assistant imports, load it directly (no HA installation needed here)
import importlib.util  # noqa: E402

spec = importlib.util.spec_from_file_location("core", COMPONENT / "core.py")
core = importlib.util.module_from_spec(spec)
sys.modules["core"] = core
spec.loader.exec_module(core)

GERMAN = re.compile(
    r"[äöüÄÖÜß]|\b(und|oder|nicht|noch|der|die|das|eine?|mit|für|Umfrage|Antwort|Speichern|Zurück|Bearbeiten|Löschen)\b"
)

HTML = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;font-family:Roboto,Arial,sans-serif;--primary-background-color:#fafafa;--card-background-color:#fff;
--primary-text-color:#141414;--secondary-text-color:#5e5e5e;--primary-color:#009AC7;--divider-color:#e0e0e0}</style>
<script>
customElements.define("ha-icon", class extends HTMLElement {});
customElements.define("ha-menu-button", class extends HTMLElement {});
window.__fehler = [];
window.addEventListener("error", (e) => window.__fehler.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => window.__fehler.push(String(e.reason && e.reason.message || e.reason)));
</script></head><body>
<script type="module">
const lang = new URLSearchParams(location.search).get("lang") || "de";
const hass = {
  language: lang, locale: { language: lang }, states: {}, user: { is_admin: true },
  callWS: async (msg) => {
    const r = await fetch("/ws", { method: "POST", body: JSON.stringify(msg) });
    const j = await r.json();
    if (j.__error) throw new Error(j.__error);
    return j;
  },
};
await import("/survey_builder_static/survey-builder-panel.js?v=test");
const p = document.createElement("survey-builder-panel");
p.narrow = window.innerWidth < 870;
p.panel = { title: lang === "de" ? "Umfragen" : "Surveys", config: { card: { basis_url: location.origin, sprache: lang, personen: [{ id: "phone" }] } } };
p.hass = hass;
document.body.append(p);
window.__hass = hass;
</script></body></html>"""


SETTINGS_ACTIONS = ("einstellungen_lesen", "einstellungen_speichern", "ziele", "ziel_stern")
TARGETS = [
    {
        "id": "phone",
        "art": "dienst",
        "person": "",
        "standard_name": "Phone",
        "name": "Phone",
        "sichtbar": True,
        "stern": True,
    },
    {
        "id": "tablet",
        "art": "dienst",
        "person": "",
        "standard_name": "Tablet",
        "name": "Tablet",
        "sichtbar": True,
        "stern": False,
    },
    {
        "id": "notify.tv",
        "art": "entitaet",
        "person": "",
        "standard_name": "TV",
        "name": "Living room TV",
        "sichtbar": False,
        "stern": False,
    },
]


def settings_stub(action: str, msg: dict) -> dict:
    """The settings live in the integration (runtime.py), not in the core: a fixed answer is enough for the page."""
    if action == "einstellungen_lesen":
        return {
            "erfolg": True,
            "einstellungen": {
                "base_url": "",
                "language": "",
                "panel_title": "",
                "panel_icon": "mdi:clipboard-text-outline",
            },
            "ziele": TARGETS,
            "info": {
                "version": "0.0.0",
                "webhook": "/api/webhook/x",
                "adresse": "https://example.org",
                "daten": "umfragen/",
                "seiten": "www/umfragen/",
            },
        }
    if action == "einstellungen_speichern":
        return {"erfolg": True, "neu_geladen": False}
    return {"erfolg": True, "ziele": [t for t in TARGETS if t["sichtbar"]] if action == "ziele" else TARGETS}


def server(base: str, www: str):
    cfg = core.Einstellungen(
        basis=base,
        vorlage=str(COMPONENT / "vorlage.html"),
        webhook_id="survey_builder_ui",
        basis_url="",
        zeitzone="Europe/Berlin",
        sprache="de",
        benachrichtigung={"phone": "phone"},
        export_ordner=os.path.join(base, "export"),
    )

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            if self.path == "/ws":
                msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                action = msg.pop("aktion")
                args = {"id": msg.pop("umfrage_id", None), "panels": []}
                if action == "hochladen":
                    args.update(
                        upload_id=msg.get("upload_id"),
                        endung=msg.get("endung"),
                        teil=msg.get("teil") or 0,
                        letzter=bool(msg.get("letzter")),
                        daten=msg.get("daten_b64"),
                    )
                else:
                    args.update({k: msg.get(k) for k in ("daten", "status", "antwort_id", "basis", "aenderungen")})
                result = settings_stub(action, msg) if action in SETTINGS_ACTIONS else core.kern(cfg, action, args)
                result["kurzlinks_aktiv"] = True
                body = json.dumps(result).encode()
            else:
                body = b"{}"
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/", "/index.html"):
                data, typ = HTML.encode(), "text/html"
            elif path.startswith("/survey_builder_static/"):
                f = COMPONENT / "frontend" / path[len("/survey_builder_static/") :]
                data, typ = f.read_bytes(), "application/json" if f.suffix == ".json" else "text/javascript"
            elif path.startswith("/local/"):
                f = Path(www) / path[len("/local/") :]
                if not f.is_file():
                    self.send_error(404)
                    return
                data = f.read_bytes()
                typ = {".html": "text/html", ".json": "application/json", ".png": "image/png"}.get(
                    f.suffix, "application/octet-stream"
                )
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", typ + "; charset=utf-8")
            self.end_headers()
            self.wfile.write(data)

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, cfg


def german_left(page) -> list[str]:
    texts = page.evaluate(
        """() => {
      const out = [];
      const walk = (n) => {
        if (n.nodeType === 3) { const t = n.data.trim(); if (t) out.push(t); return; }
        if (n.nodeType !== 1 && n.nodeType !== 11) return;
        if (n.tagName === "STYLE" || n.tagName === "SCRIPT") return;
        if (n.nodeType === 1) for (const a of ["placeholder", "title", "aria-label"]) { const v = n.getAttribute(a); if (v) out.push(v); }
        if (n.tagName === "TEXTAREA") return;
        if (n.shadowRoot) walk(n.shadowRoot);
        for (const k of n.childNodes) walk(k);
      };
      walk(document.body);
      return out;
    }"""
    )
    return sorted({t for t in texts if GERMAN.search(t)})


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="shots")
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    base = tempfile.mkdtemp()
    www = os.path.join(base, "www")
    os.makedirs(os.path.join(base, "umfragen"))
    os.makedirs(www)
    httpd, cfg = server(base, www)
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"

    # sample data: one published survey with answers, one draft, one own short link
    karten = [
        {"id": "name", "typ": "kurztext", "titel": "Name", "pflicht": True},
        {
            "id": "essen",
            "typ": "auswahl",
            "titel": "Essen",
            "kontingent": True,
            "optionen": [{"id": "a", "text": "Pizza", "max": 5}, {"id": "b", "text": "Pasta"}],
            "sonstiges": True,
        },
        {"id": "sterne", "typ": "sterne", "titel": "Wie war's?"},
        {"id": "zahl", "typ": "zahl", "titel": "Personen", "min": 1, "max": 10},
    ]
    r = core.kern(
        cfg,
        "neu",
        {
            "daten": {
                "titel": "Sommerfest",
                "beschreibung": "Bitte bis Freitag.",
                "max_antworten": 20,
                "benachrichtigung": ["phone"],
                "karten": karten,
            }
        },
    )
    sid = r["umfrage"]["id"]
    core.kern(cfg, "veroeffentlichen", {"id": sid})
    token = core.kern(cfg, "lesen", {"id": sid})["umfrage"]["token"]
    for i, name in enumerate(["Anna", "Ben", "Cem"]):
        core.kern(
            cfg,
            "antwort",
            {
                "token": token,
                "antworten": {
                    "name": name,
                    "essen": {"o": ["a" if i % 2 else "b"]},
                    "sterne": 4 + i % 2,
                    "zahl": i + 1,
                },
            },
        )
    core.kern(cfg, "neu", {"daten": {"titel": "Ausflug", "karten": karten[:1]}})
    core.kern(
        cfg,
        "link_neu",
        {"daten": {"ziel": "https://example.org/formular", "titel": "Formular", "code": "form1"}, "panels": []},
    )

    from playwright.sync_api import sync_playwright

    errors: dict = {"javascript": [], "http": [], "german_in_english": {}}
    with sync_playwright() as p:
        browser = (
            p.chromium.launch(executable_path=shutil.which("google-chrome") or None)
            if os.environ.get("UI_SYSTEM_CHROME")
            else p.chromium.launch()
        )
        for lang in ("de", "en"):
            for name, size in (("desktop", (1280, 900)), ("phone", (390, 844))):
                page = browser.new_page(viewport={"width": size[0], "height": size[1]})
                page.on(
                    "console",
                    lambda m: (
                        m.type == "error"
                        and "Failed to load resource" not in m.text
                        and errors["javascript"].append(m.text)
                    ),
                )
                page.on("response", lambda r: r.status >= 400 and errors["http"].append(f"{r.status} {r.url}"))
                page.goto(url + "?lang=" + lang)
                page.wait_for_timeout(1500)
                page.screenshot(path=str(out / f"{lang}-{name}-list.png"), full_page=True)
                if name == "desktop":
                    found = german_left(page) if lang == "en" else []
                    labels = {
                        "editor": ("Bearbeiten", "Edit"),
                        "results": ("Ergebnisse", "Results"),
                        "shortlinks": ("Kurzlinks", "Short links"),
                        "settings": ("Einstellungen", "Settings"),
                    }
                    for view, names in labels.items():
                        page.close()
                        page = browser.new_page(viewport={"width": size[0], "height": size[1]})
                        page.on(
                            "console",
                            lambda m: (
                                m.type == "error"
                                and "Failed to load resource" not in m.text
                                and errors["javascript"].append(m.text)
                            ),
                        )
                        page.goto(url + "?lang=" + lang)
                        page.wait_for_timeout(1500)
                        page.locator("umfragen-card button").filter(
                            has_text=re.compile(r"^\s*" + names[lang == "en"] + r"\s*\d*\s*$")
                        ).last.click()
                        page.wait_for_timeout(1200)
                        page.screenshot(path=str(out / f"{lang}-{name}-{view}.png"), full_page=True)
                        if lang == "en":
                            found += german_left(page)
                    if lang == "en":
                        errors["german_in_english"] = sorted(set(found))
                errors["javascript"] += page.evaluate("window.__fehler")
                page.close()
            # public page
            cfg.sprache = lang
            core.kern(cfg, "seiten_erneuern", {})
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.on(
                "console",
                lambda m: (
                    m.type == "error"
                    and "Failed to load resource" not in m.text
                    and errors["javascript"].append(m.text)
                ),
            )
            page.on("response", lambda r: r.status >= 400 and errors["http"].append(f"{r.status} {r.url}"))
            page.goto(url + f"local/umfragen/{token}.html")
            page.wait_for_timeout(800)
            page.screenshot(path=str(out / f"{lang}-public.png"), full_page=True)
            if lang == "en":
                errors["german_public"] = [
                    t
                    for t in german_left(page)
                    if t not in ("Sommerfest", "Bitte bis Freitag.", "Essen", "Wie war's?", "Personen")
                ]
            page.close()
        browser.close()
    httpd.shutdown()
    (out / "errors.json").write_text(json.dumps(errors, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(errors, ensure_ascii=False, indent=1))
    return 1 if errors["javascript"] else 0


if __name__ == "__main__":
    sys.exit(main())
