"""Set-up and options of Survey Builder."""

from __future__ import annotations

import json
import os
import re
import secrets
from collections import Counter
from pathlib import Path
from typing import Any

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback

from . import settings
from .const import (
    CONF_WEBHOOK_ID,
    DATA_FOLDER,
    DEFAULT_OPTIONS,
    DOMAIN,
    NAME,
    PUBLIC_FOLDER,
)

WEBHOOK_RE = re.compile(r"^/api/webhook/([A-Za-z0-9_-]{8,100})$")
# The former Pyscript version had the webhook id as a constant in its file
OLD_CODE_RE = re.compile(r"""^WEBHOOK_ID\s*=\s*["']([A-Za-z0-9_-]{8,100})["']""", re.MULTILINE)
OLD_CODE_FILES = ("pyscript/umfragen.py",)
ID_RE = re.compile(r"^[a-f0-9]{12}$")
TOKEN_JSON_RE = re.compile(r"^[a-f0-9]{20}\.json$")


def scan_existing(config_dir: str) -> dict:
    """Surveys of an earlier installation (or of the former Pyscript version).

    Returns the number of surveys, the webhook id the published pages post to (so that open
    and cached pages keep working) and the settings saved by an earlier installation.
    The webhook id is read from the public pages of open surveys; if all surveys are closed
    (closed pages carry no webhook), from the old Pyscript file.
    """
    data = os.path.join(config_dir, DATA_FOLDER)
    public = os.path.join(config_dir, *PUBLIC_FOLDER)
    surveys = 0
    try:
        for name in os.listdir(data):
            if ID_RE.match(name) and os.path.isfile(os.path.join(data, name, "umfrage.json")):
                surveys += 1
    except OSError:
        pass
    hooks: Counter = Counter()
    try:
        for name in os.listdir(public):
            if not TOKEN_JSON_RE.match(name):
                continue
            try:
                with open(os.path.join(public, name), encoding="utf-8") as file:
                    page = json.load(file)
            except (OSError, ValueError):
                continue
            match = WEBHOOK_RE.match(str(page.get("webhook") or ""))
            if match:
                hooks[match.group(1)] += 1
    except OSError:
        pass
    webhook_id = hooks.most_common(1)[0][0] if hooks else None
    if webhook_id is None and surveys:
        for relative in OLD_CODE_FILES:
            try:
                match = OLD_CODE_RE.search(Path(config_dir, relative).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if match:
                webhook_id = match.group(1)
                break
    return {"surveys": surveys, "webhook_id": webhook_id, "settings": settings.load_file(config_dir)}


class SurveyBuilderConfigFlow(ConfigFlow, domain=DOMAIN):
    """One click; existing surveys and saved settings are taken over automatically."""

    VERSION = 1

    def __init__(self) -> None:
        self._found: dict = {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if not self._found:
            self._found = await self.hass.async_add_executor_job(scan_existing, self.hass.config.config_dir)
        if user_input is not None:
            webhook_id = self._found["webhook_id"] or "survey_builder_" + secrets.token_hex(16)
            return self.async_create_entry(
                title=NAME,
                data={CONF_WEBHOOK_ID: webhook_id},
                options={**DEFAULT_OPTIONS, **(self._found.get("settings") or {})},
            )
        # With surveys of an earlier installation the form says that they are taken over.
        return self.async_show_form(
            step_id="takeover" if self._found["surveys"] else "user",
            description_placeholders={"surveys": str(self._found["surveys"])},
            last_step=True,
        )

    async def async_step_takeover(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self.async_step_user(user_input if user_input is not None else {})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return SurveyBuilderOptionsFlow()


class SurveyBuilderOptionsFlow(OptionsFlow):
    """All settings are in the sidebar page; this dialog only says so."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=dict(self.config_entry.options))
        return self.async_show_form(step_id="init", last_step=True)
