"""Survey Builder – HTTP views: short links and export downloads.

Short links: GET /<code> -> 302 to the survey or to the own target address.
The table code -> target is written by the core to <config>/umfragen/kurzlinks.json:
  - value = 20 hex characters      -> /local/umfragen/<token>.html (survey)
  - value = http(s) address        -> that address (own short link)
  - value = {"z": address, "p": sha256("kurzlink:<code>:<password>")} -> password page first
Codes: 3-30 characters a-z, 0-9, hyphen, always at least one digit. Home Assistant's own
pages (/lovelace, /config, ...) never contain a digit; dashboards are handled before anyway.
Unknown codes give 404. Clicks are counted in memory and saved at most every 2 minutes (and
when Home Assistant stops) to kurzlink_klicks.json – no personal data.

Exports: GET /api/survey_builder/export/<32 hex>/<name>.pdf|.jpg – needs a login or a
signed link (auth/sign_path); used by the Home Assistant app, which cannot save files
created in the browser.
"""

from __future__ import annotations

import hashlib
import hmac
import html
import json
import os
import re
import time
from urllib.parse import quote

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util import dt as dt_util

from . import core
from .const import EXPORT_URL

# ruff: noqa: E501 – the HTML pages below are kept on long lines

TOKEN_RE = re.compile(r"^[a-f0-9]{20}$")
TARGET_RE = re.compile(r"^https?://[^\s<>\"]{3,2000}$", re.IGNORECASE)
HASH_RE = re.compile(r"^[a-f0-9]{64}$")
LOCK_WINDOW = 600  # seconds
MAX_FAIL_IP = 8  # failed attempts per device (IP) and link in the window
MAX_FAIL_LINK = 40  # failed attempts per link in the window (all devices)

TEXTS = {
    "de": {
        "lang": "de",
        "pw_title": "Passwort erforderlich",
        "pw_head": "🔒 Passwort erforderlich",
        "pw_text": "Dieser Link ist geschützt. Bitte gib das Passwort ein, das du zusammen mit dem Link bekommen hast.",
        "pw_field": "Passwort",
        "pw_button": "Weiter",
        "pw_wrong": "Das Passwort stimmt nicht.",
        "pw_locked": "Zu viele Fehlversuche – bitte in 10 Minuten noch einmal versuchen.",
        "nf_title": "Link nicht gefunden",
        "nf_text": "Dieser Link ist nicht (mehr) gültig. Bitte frag bei der Person nach, die ihn dir geschickt hat.",
    },
    "en": {
        "lang": "en",
        "pw_title": "Password required",
        "pw_head": "🔒 Password required",
        "pw_text": "This link is protected. Please enter the password you received together with the link.",
        "pw_field": "Password",
        "pw_button": "Continue",
        "pw_wrong": "The password is not correct.",
        "pw_locked": "Too many failed attempts – please try again in 10 minutes.",
        "nf_title": "Link not found",
        "nf_text": "This link is not (or no longer) valid. Please ask the person who sent it to you.",
    },
}

PASSWORD_PAGE = """<!doctype html><html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer"><title>{pw_title}</title>
<style>:root{{--akzent:#009AC7;--bg:#FAFAFA;--karte:#fff;--text:#141414;--text2:#5e5e5e;--linie:#e0e0e0;--fehler:#db4437}}
@media (prefers-color-scheme: dark){{:root{{--bg:#111;--karte:#1c1c1c;--text:#e1e1e1;--text2:#9b9b9b;--linie:#333;--fehler:#ff7a6e}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}}
form{{background:var(--karte);border:1px solid var(--linie);border-top:8px solid var(--akzent);border-radius:12px;padding:24px;width:100%;max-width:420px;display:flex;flex-direction:column;gap:14px}}
h1{{font-size:20px;margin:0}}p{{margin:0;color:var(--text2)}}
input{{font:inherit;font-size:17px;color:inherit;background:transparent;border:0;border-bottom:1.5px solid var(--linie);padding:10px 2px;outline:none;width:100%}}
input:focus{{border-color:var(--akzent)}}
button{{font:inherit;font-weight:600;border:0;border-radius:10px;padding:12px 26px;min-height:48px;cursor:pointer;background:var(--akzent);color:#fff;align-self:flex-start}}
.f{{color:var(--fehler);font-size:14px;min-height:1em}}</style></head>
<body><form method="post" autocomplete="off"><h1>{pw_head}</h1>
<p>{pw_text}</p>
<input type="text" name="pw" placeholder="{pw_field}" aria-label="{pw_field}" autocapitalize="off" spellcheck="false" autofocus required maxlength="100">
<div class="f">{error}</div><button type="submit">{pw_button}</button></form></body></html>"""

NOT_FOUND_PAGE = """<!doctype html><html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>{nf_title}</title>
<style>body{{margin:0;background:#FAFAFA;color:#141414;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}}
div{{background:#fff;border:1px solid #e0e0e0;border-top:8px solid #009AC7;border-radius:12px;padding:24px;max-width:420px}}
h1{{font-size:20px;margin:0 0 8px}}p{{margin:0;color:#5e5e5e}}
@media (prefers-color-scheme: dark){{body{{background:#111;color:#e1e1e1}}div{{background:#1c1c1c;border-color:#333}}p{{color:#9b9b9b}}}}</style></head>
<body><div><h1>{nf_title}</h1><p>{nf_text}</p></div></body></html>"""


class ShortLinkView(HomeAssistantView):
    """GET /<code> -> 302 to the survey or the target address."""

    url = r"/{code:(?=[a-z0-9-]*[0-9])[a-z0-9][a-z0-9-]{1,28}[a-z0-9]}"
    name = "survey_builder:shortlink"
    requires_auth = False
    cors_allowed = False

    def __init__(self, table_path: str, clicks_path: str) -> None:
        self._path = table_path
        self._clicks_path = clicks_path
        self._mtime: float | None = None
        self._table: dict = {}
        self.clicks: dict[str, dict] = {}
        self.changed = False
        self._fails: dict[str, list[float]] = {}
        self.active = False  # a route cannot be removed: while the entry is not loaded it answers 404
        self.language = "de"

    # ---- table ----
    def _load(self) -> dict:
        try:
            mtime = os.path.getmtime(self._path)
        except OSError:
            return {}
        if mtime != self._mtime:
            try:
                with open(self._path, encoding="utf-8") as file:
                    data = json.load(file)
                table: dict = {}
                for key, value in data.items():
                    if isinstance(value, str) and (TOKEN_RE.match(value) or TARGET_RE.match(value)):
                        table[key] = value
                    elif (
                        isinstance(value, dict)
                        and isinstance(value.get("z"), str)
                        and TARGET_RE.match(value["z"])
                        and isinstance(value.get("p"), str)
                        and HASH_RE.match(value["p"])
                    ):
                        table[key] = {"z": value["z"], "p": value["p"]}
                self._table = table
                self._mtime = mtime
            except (OSError, ValueError, AttributeError):
                return self._table
        return self._table

    # ---- click counter ----
    def load_clicks(self) -> None:
        try:
            with open(self._clicks_path, encoding="utf-8") as file:
                data = json.load(file)
            if isinstance(data, dict):
                self.clicks = {k: v for k, v in data.items() if isinstance(v, dict)}
        except (OSError, ValueError):
            self.clicks = {}

    def save_clicks(self) -> None:
        self.changed = False
        data = json.dumps(self.clicks, ensure_ascii=False)
        tmp = self._clicks_path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as file:
                file.write(data)
            os.replace(tmp, self._clicks_path)
        except OSError:
            self.changed = True

    def _texts(self) -> dict:
        return TEXTS.get(self.language, TEXTS["en"])

    def _not_found(self) -> web.Response:
        return web.Response(
            status=404,
            text=NOT_FOUND_PAGE.format(**{k: html.escape(v) for k, v in self._texts().items()}),
            content_type="text/html",
            headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex"},
        )

    def _password_page(self, error: str = "", status: int = 200) -> web.Response:
        values = {k: html.escape(v) for k, v in self._texts().items()}
        return web.Response(
            status=status,
            text=PASSWORD_PAGE.format(error=html.escape(error), **values),
            content_type="text/html",
            headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer"},
        )

    def _forward(self, code: str, target: str, status: int = 302) -> web.Response:
        entry = self.clicks.setdefault(code, {"n": 0})
        entry["n"] = int(entry.get("n") or 0) + 1
        entry["zuletzt"] = dt_util.now().isoformat(timespec="seconds")
        self.changed = True
        location = f"/local/umfragen/{target}.html" if TOKEN_RE.match(target) else target
        return web.Response(
            status=status,
            headers={
                "Location": location,
                "Cache-Control": "no-store",
                "X-Robots-Tag": "noindex",
                "Referrer-Policy": "no-referrer",
            },
        )

    def _locked(self, keys: list[str]) -> bool:
        limit = time.monotonic() - LOCK_WINDOW
        for key, maximum in zip(keys, (MAX_FAIL_IP, MAX_FAIL_LINK), strict=True):
            times = [t for t in self._fails.get(key, []) if t > limit]
            if times:
                self._fails[key] = times
            else:
                self._fails.pop(key, None)
            if len(times) >= maximum:
                return True
        return False

    async def get(self, request: web.Request, code: str) -> web.Response:
        if not self.active:
            return self._not_found()
        table = await request.app[KEY_HASS].async_add_executor_job(self._load)
        target = table.get(code)
        if not target:
            return self._not_found()
        if isinstance(target, dict):
            return self._password_page()
        return self._forward(code, target)

    async def post(self, request: web.Request, code: str) -> web.Response:
        """Check the password (protected links only)."""
        if not self.active:
            return self._not_found()
        table = await request.app[KEY_HASS].async_add_executor_job(self._load)
        target = table.get(code)
        if not isinstance(target, dict):
            return self._not_found()
        ip = str(request.remote or "")
        keys = [f"{code}|{ip}", code]
        if self._locked(keys):
            return self._password_page(self._texts()["pw_locked"], 429)
        try:
            form = await request.post()
            password = str(form.get("pw") or "").strip()[:100]
        except Exception:  # noqa: BLE001 – a broken request counts as a wrong password
            password = ""
        expected = target["p"]
        actual = hashlib.sha256(f"kurzlink:{code}:{password}".encode()).hexdigest()
        if password and hmac.compare_digest(actual, expected):
            return self._forward(code, target["z"], 303)
        now = time.monotonic()
        for key in keys:
            self._fails.setdefault(key, []).append(now)
        if len(self._fails) > 5000:  # limit memory
            self._fails.clear()
        return self._password_page(self._texts()["pw_wrong"], 403)


class ExportView(HomeAssistantView):
    """PDF/JPG export for the Home Assistant app (login or signed link)."""

    url = EXPORT_URL + "/{part}/{name}"
    name = "api:survey_builder:export"
    requires_auth = True

    def __init__(self, folder: str) -> None:
        self._folder = folder

    async def get(self, request: web.Request, part: str, name: str) -> web.Response:
        if (
            not core.EXPORT_RE.match(part)
            or "/" in name
            or "\\" in name
            or ".." in name
            or core._export_name(name) != name
        ):
            raise web.HTTPNotFound
        path = os.path.join(self._folder, part, name)

        def _read() -> bytes | None:
            try:
                with open(path, "rb") as file:
                    return file.read()
            except OSError:
                return None

        data = await request.app[KEY_HASS].async_add_executor_job(_read)
        if data is None:
            raise web.HTTPNotFound
        return web.Response(
            body=data,
            content_type="application/pdf" if name.endswith(".pdf") else "image/jpeg",
            headers={
                # inline: iOS opens it in its viewer (save/share there), Android downloads via the link's download attribute
                "Content-Disposition": "inline; filename*=UTF-8''" + quote(name),
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )
