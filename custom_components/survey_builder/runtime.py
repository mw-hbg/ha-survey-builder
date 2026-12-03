"""Survey Builder – runtime: calls into the core, exports, webhook, notifications."""

from __future__ import annotations

import logging
import os
import secrets
import tempfile
import time
from typing import Any

from aiohttp import web
from homeassistant.core import HomeAssistant

from . import core
from .const import EXPORT_URL, MAX_PER_MINUTE, MAX_TOTAL_MINUTE, MIN_TIME_MS, PANEL_URL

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
)

EXPORT_VALID = 600  # seconds a one-time export key is valid
TOKEN_RE = core.re.compile(r"^[a-f0-9]{20}$")
RECEIPT_RE = core.re.compile(r"^[a-f0-9]{16}$")


def export_folder() -> str:
    """Exports for the Home Assistant app live 15 minutes in a private temporary folder."""
    return os.path.join(tempfile.gettempdir(), "survey_builder_export")


class Runtime:
    """Everything the entry needs while it is loaded."""

    def __init__(self, hass: HomeAssistant, cfg: core.Einstellungen) -> None:
        self.hass = hass
        self.cfg = cfg
        self._exports: dict[str, dict] = {}
        self._rate: dict[str, int] = {}
        self.card_config: dict = {}

    # ------------------------------------------------------------------ core
    async def async_call(self, action: str, args: dict) -> dict:
        """One action of the core (blocking file work in the executor)."""
        if action in ("export_start", "export_status"):
            return await self._export_manage(action, args.get("daten"))
        if action == "link_neu":
            args = {**args, "panels": list(self.hass.data.get("frontend_panels", {}).keys())}
        result = await self.hass.async_add_executor_job(core.kern, self.cfg, action, args)
        if isinstance(result, dict):
            # short links are built in now – they always work while the integration is loaded
            result["kurzlinks_aktiv"] = True
        return result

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
        for target in e["benachrichtigung"]:
            if not self.hass.services.has_service("notify", target):
                _LOGGER.warning("Notify service notify.%s does not exist", target)
                continue
            try:
                await self.hass.services.async_call(
                    "notify",
                    target,
                    {
                        "title": title,
                        "message": " · ".join(parts),
                        "data": {"url": url, "clickAction": url, "group": "umfragen", "tag": "umfrage-" + e["id"]},
                    },
                    blocking=False,
                )
            except Exception as err:  # noqa: BLE001 – one failing phone must not stop the others
                _LOGGER.warning("Push message to notify.%s failed: %s", target, err)
