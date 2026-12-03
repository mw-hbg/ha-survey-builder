"""Survey Builder – runtime: calls into the core, exports, webhook, notifications."""

from __future__ import annotations

import logging
import os
import secrets
import tempfile
import time
from typing import Any

from aiohttp import web
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from . import core, settings
from .const import (
    CONF_NOTIFY,
    DATA_FOLDER,
    DEFAULT_OPTIONS,
    EXPORT_URL,
    MAX_PER_MINUTE,
    MAX_TOTAL_MINUTE,
    MIN_TIME_MS,
    PANEL_URL,
    PUBLIC_FOLDER,
)

_LOGGER = logging.getLogger(__name__)

# Actions the sidebar page may call (same list as the former Pyscript service, plus the
# media upload and the step-by-step builder that used to be own services).
ACTIONS = (
    "liste",
    "vorlage",
    "seiten_erneuern",
    "neu",
    "lesen",
    "speichern",
    "veroeffentlichen",
    "status",
    "duplizieren",
    "ergebnisse",
    "antwort_loeschen",
    "ergebnisse_loeschen",
    "antwort_wiederherstellen",
    "antwort_endgueltig",
    "archivieren",
    "papierkorb",
    "loeschen",
    "wiederherstellen",
    "endgueltig_loeschen",
    "papierkorb_leeren",
    "verwerfen",
    "verwerfen_rueckgaengig",
    "links_liste",
    "link_neu",
    "link_aendern",
    "link_papierkorb",
    "link_wiederherstellen",
    "link_endgueltig",
    "export_start",
    "export_status",
    "hochladen",
    "baukasten",
    "einstellungen_lesen",
    "einstellungen_speichern",
    "ziele",
    "ziel_stern",
)
# Only for the sidebar page (administrators), not for automations and AI assistants
PAGE_ONLY_ACTIONS = (
    "hochladen",
    "export_start",
    "export_status",
    "einstellungen_lesen",
    "einstellungen_speichern",
    "ziele",
    "ziel_stern",
)

EXPORT_VALID = 600  # seconds a one-time export key is valid
TOKEN_RE = core.re.compile(r"^[a-f0-9]{20}$")
RECEIPT_RE = core.re.compile(r"^[a-f0-9]{16}$")


def export_folder() -> str:
    """Exports for the Home Assistant app live 15 minutes in a private temporary folder."""
    return os.path.join(tempfile.gettempdir(), "survey_builder_export")


class Runtime:
    """Everything the entry needs while it is loaded."""

    def __init__(self, hass: HomeAssistant, cfg: core.Einstellungen, entry: ConfigEntry, version: str = "") -> None:
        self.hass = hass
        self.cfg = cfg
        self.entry = entry
        self.version = version
        self._exports: dict[str, dict] = {}
        self._rate: dict[str, int] = {}
        self.card_config: dict = {}

    # ------------------------------------------------------------------ core
    async def async_call(self, action: str, args: dict) -> dict:
        """One action of the core (blocking file work in the executor)."""
        if action in ("export_start", "export_status"):
            return await self._export_manage(action, args.get("daten"))
        if action in ("einstellungen_lesen", "einstellungen_speichern", "ziele", "ziel_stern"):
            return await self._settings(action, args)
        if action == "link_neu":
            args = {**args, "panels": list(self.hass.data.get("frontend_panels", {}).keys())}
        self._refresh_targets()
        result = await self.hass.async_add_executor_job(core.kern, self.cfg, action, args)
        if isinstance(result, dict):
            # short links are built in now – they always work while the integration is loaded
            result["kurzlinks_aktiv"] = True
        return result

    # -------------------------------------------------------------- settings
    @property
    def options(self) -> dict:
        return {key: self.entry.options.get(key, default) for key, default in DEFAULT_OPTIONS.items()}

    def _refresh_targets(self) -> None:
        """Surveys may choose every notify target that exists now (also the hidden ones, if already chosen)."""
        known = {t["id"]: t["id"] for t in settings.list_targets(self.hass, self.options.get(CONF_NOTIFY))}
        self.cfg.benachrichtigung.clear()
        self.cfg.benachrichtigung.update(known)

    def _targets(self) -> list[dict]:
        return settings.list_targets(self.hass, self.options.get(CONF_NOTIFY))

    async def _save_options(self, options: dict) -> None:
        self.hass.config_entries.async_update_entry(self.entry, options=options)
        try:
            await self.hass.async_add_executor_job(settings.save_file, self.hass.config.config_dir, options)
        except OSError as err:  # the copy is a convenience, never an error for the administrator
            _LOGGER.warning("Could not save the copy of the settings: %s", err)

    async def _settings(self, action: str, args: dict) -> dict:
        options = self.options
        if action == "ziele":
            return {"erfolg": True, "ziele": self._targets()}
        if action == "einstellungen_lesen":
            return {
                "erfolg": True,
                "einstellungen": {k: options.get(k) for k in DEFAULT_OPTIONS if k != CONF_NOTIFY},
                "ziele": self._targets(),
                "info": {
                    "version": self.version,
                    "webhook": "/api/webhook/" + self.cfg.webhook_id,
                    "adresse": self.cfg.basis_url,
                    "daten": DATA_FOLDER + "/",
                    "seiten": "/".join(PUBLIC_FOLDER) + "/",
                },
            }
        if action == "ziel_stern":
            target = args.get("id")
            notify = settings.sanitize_notify(options.get(CONF_NOTIFY))
            if not isinstance(target, str) or not settings.TARGET_RE.match(target):
                return {"erfolg": False, "fehler": "Ungültiges Ziel"}
            stars = [x for x in notify["starred"] if x != target]
            if args.get("stern"):
                stars.append(target)
            await self._save_options({**options, CONF_NOTIFY: {**notify, "starred": stars}})
            return {"erfolg": True, "ziele": self._targets()}
        # einstellungen_speichern
        try:
            new = settings.sanitize(args.get("daten"), options)
        except settings.SettingsError as err:
            german = (self.hass.config.language or "").startswith("de")
            text = {
                "invalid_url": (
                    "Bitte eine Adresse mit http oder https und Hostname angeben, ohne Pfad.",
                    "Please enter an address with http or https and a host name, without a path.",
                ),
                "invalid_language": ("Ungültige Sprache.", "Invalid language."),
                "invalid_icon": (
                    "Ungültiges Symbol (z. B. mdi:clipboard-text-outline).",
                    "Invalid icon (e.g. mdi:clipboard-text-outline).",
                ),
            }.get(str(err), ("Ungültige Einstellung.", "Invalid setting."))
            return {"erfolg": False, "fehler": text[0 if german else 1], "feld": err.field}
        structural = {k: v for k, v in new.items() if k != CONF_NOTIFY} != {
            k: v for k, v in options.items() if k != CONF_NOTIFY
        }
        await self._save_options(new)
        if structural:
            # address, language, sidebar entry: the entry is set up again with the new values
            await self.hass.config_entries.async_reload(self.entry.entry_id)
        return {"erfolg": True, "neu_geladen": structural}

    # --------------------------------------------------------------- exports
    async def _export_manage(self, action: str, data: Any) -> dict:
        now = time.time()
        for key in [k for k, v in self._exports.items() if now - v["zeit"] > core.EXPORT_HALTEN]:
            del self._exports[key]
        data = data if isinstance(data, dict) else {}
        if action == "export_start":
            await self.hass.async_add_executor_job(core._export_aufraeumen, self.cfg.export_ordner)
            name = core._export_name(data.get("name"))
            if not name:
                return {"erfolg": False, "fehler": "Ungültiger Dateiname"}
            if len(self._exports) > 50:
                return {"erfolg": False, "fehler": "Zu viele Exporte gleichzeitig"}
            key = secrets.token_hex(16)
            self._exports[key] = {"zeit": now, "name": name}
            return {"erfolg": True, "schluessel": key, "webhook": "/api/webhook/" + self.cfg.webhook_id}
        entry = self._exports.get(data.get("schluessel")) if isinstance(data.get("schluessel"), str) else None
        if not entry:
            return {"erfolg": False, "fehler": "Export nicht gefunden oder abgelaufen"}
        return {
            "erfolg": True,
            "fertig": bool(entry.get("pfad")),
            "pfad": EXPORT_URL + entry["pfad"] if entry.get("pfad") else None,
            "export_fehler": entry.get("fehler"),
        }

    async def _export_receive(self, payload: dict) -> None:
        key = payload.get("x")
        if not isinstance(key, str) or not core.EXPORT_RE.match(key):
            return
        entry = self._exports.get(key)
        if not entry or entry.get("benutzt") or time.time() - entry["zeit"] > EXPORT_VALID:
            return
        entry["benutzt"] = True
        data = payload.get("d")
        if not isinstance(data, str):
            entry["fehler"] = "Keine Daten erhalten"
            return
        try:
            result = await self.hass.async_add_executor_job(
                core._export_schreiben, self.cfg.export_ordner, entry["name"], data
            )
        except Exception as err:  # noqa: BLE001 – reported to the page, never raised into the webhook
            _LOGGER.warning("Export could not be saved: %s", err)
            entry["fehler"] = "Datei konnte nicht gespeichert werden"
            return
        if result.startswith("/"):
            entry["pfad"] = result
        else:
            entry["fehler"] = result

    async def async_cleanup(self, _now=None) -> None:
        await self.hass.async_add_executor_job(core._export_aufraeumen, self.cfg.export_ordner)

    # --------------------------------------------------------------- webhook
    def _brake(self, key: str, limit: int) -> bool:
        minute = int(time.time() // 60)
        for k in list(self._rate):
            if not k.endswith(":" + str(minute)):
                del self._rate[k]
        k = f"{key}:{minute}"
        self._rate[k] = self._rate.get(k, 0) + 1
        return self._rate[k] > limit

    async def async_handle_webhook(self, hass: HomeAssistant, webhook_id: str, request: web.Request) -> None:
        """Public answers of a survey (no login, checked against the published survey) and
        export files of the Home Assistant app (one-time key)."""
        try:
            payload = await request.json()
        except ValueError:
            return
        if not isinstance(payload, dict):
            return
        if "x" in payload:
            await self._export_receive(payload)
            return
        token = payload.get("u")
        if not isinstance(token, str) or not TOKEN_RE.match(token):
            return
        if self._brake("*", MAX_TOTAL_MINUTE) or self._brake(token, MAX_PER_MINUTE):
            return
        receipt = payload.get("r") if isinstance(payload.get("r"), str) and RECEIPT_RE.match(payload["r"]) else None
        if payload.get("website"):  # hidden spam field
            return
        try:
            too_fast = int(payload.get("t", 0)) < MIN_TIME_MS
        except (TypeError, ValueError):
            return
        if too_fast:
            return
        result = await hass.async_add_executor_job(
            core.kern,
            self.cfg,
            "antwort",
            {"token": token, "antworten": payload.get("a"), "schluessel": payload.get("k")},
        )
        if not result.get("erfolg"):
            _LOGGER.info("Survey answer rejected: %s", result.get("fehler"))
        if receipt:
            await hass.async_add_executor_job(
                core.kern,
                self.cfg,
                "quittung",
                {"r": receipt, "ok": bool(result.get("erfolg")), "grund": result.get("grund", "")},
            )
        if result.get("erfolg") and result.get("benachrichtigung"):
            await self._notify(result)

    async def _notify(self, e: dict) -> None:
        german = (self.hass.config.language or "").startswith("de")
        parts = []
        if e.get("name"):
            parts.append(e["name"])
        n = e["anzahl"]
        if german:
            parts.append(f"{n} {'Antwort' if n == 1 else 'Antworten'} insgesamt")
        else:
            parts.append(f"{n} {'answer' if n == 1 else 'answers'} in total")
        rest = e.get("rest")
        if rest is not None:
            if german:
                parts.append("ausgebucht" if rest <= 0 else f"noch {rest} {'Platz' if rest == 1 else 'Plätze'} frei")
            else:
                parts.append("fully booked" if rest <= 0 else f"{rest} {'place' if rest == 1 else 'places'} left")
        title = ("Neue Antwort: " if german else "New answer: ") + e["titel"]
        url = "/" + PANEL_URL
        message = " · ".join(parts)
        for target in e["benachrichtigung"]:
            try:
                if "." in target:  # notify entity
                    if self.hass.states.get(target) is None:
                        _LOGGER.warning("Notify entity %s does not exist", target)
                        continue
                    await self.hass.services.async_call(
                        "notify",
                        "send_message",
                        {"entity_id": target, "title": title, "message": message},
                        blocking=False,
                    )
                    continue
                if not self.hass.services.has_service("notify", target):
                    _LOGGER.warning("Notify service notify.%s does not exist", target)
                    continue
                await self.hass.services.async_call(
                    "notify",
                    target,
                    {
                        "title": title,
                        "message": message,
                        "data": {"url": url, "clickAction": url, "group": "umfragen", "tag": "umfrage-" + e["id"]},
                    },
                    blocking=False,
                )
            except Exception as err:  # noqa: BLE001 – one failing phone must not stop the others
                _LOGGER.warning("Push message to %s failed: %s", target, err)
