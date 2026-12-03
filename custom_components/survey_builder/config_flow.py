"""Set-up and options of Survey Builder."""

from __future__ import annotations

import json
import os
import re
import secrets
from collections import Counter
from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import selector

from .const import (
    CONF_BASE_URL,
    CONF_LANGUAGE,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    CONF_RECIPIENTS,
    CONF_WEBHOOK_ID,
    DATA_FOLDER,
    DEFAULT_ICON,
    DEFAULT_OPTIONS,
    DOMAIN,
    NAME,
    PUBLIC_FOLDER,
)

WEBHOOK_RE = re.compile(r"^/api/webhook/([A-Za-z0-9_-]{8,100})$")
ID_RE = re.compile(r"^[a-f0-9]{12}$")
TOKEN_JSON_RE = re.compile(r"^[a-f0-9]{20}\.json$")


def scan_existing(config_dir: str) -> dict:
    """Surveys of an earlier installation (or of the former Pyscript version).

    Returns the number of surveys, the webhook id the published pages post to (so that open
    and cached pages keep working) and the notification keys used by the surveys.
    """
    data = os.path.join(config_dir, DATA_FOLDER)
    public = os.path.join(config_dir, *PUBLIC_FOLDER)
    surveys = 0
    keys: Counter = Counter()
    try:
        for name in os.listdir(data):
            if not ID_RE.match(name):
                continue
            try:
                with open(os.path.join(data, name, "umfrage.json"), encoding="utf-8") as file:
                    survey = json.load(file)
            except (OSError, ValueError):
                continue
            surveys += 1
            for part in ("entwurf", "veroeffentlicht"):
                for key in (survey.get(part) or {}).get("benachrichtigung") or []:
                    keys[str(key)] += 1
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
    return {
        "surveys": surveys,
        "webhook_id": hooks.most_common(1)[0][0] if hooks else None,
        "notify_keys": [k for k, _ in keys.most_common()],
    }


def notify_services(hass: HomeAssistant) -> list[str]:
    return sorted(hass.services.async_services().get("notify", {}).keys())


class SurveyBuilderConfigFlow(ConfigFlow, domain=DOMAIN):
    """One click; existing surveys are taken over automatically."""

    VERSION = 1

    def __init__(self) -> None:
        self._found: dict = {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if not self._found:
            self._found = await self.hass.async_add_executor_job(scan_existing, self.hass.config.config_dir)
        if user_input is not None:
            services = notify_services(self.hass)
            recipients = [k for k in self._found["notify_keys"] if k in services]
            webhook_id = self._found["webhook_id"] or "survey_builder_" + secrets.token_hex(16)
            return self.async_create_entry(
                title=NAME,
                data={CONF_WEBHOOK_ID: webhook_id},
                options={**DEFAULT_OPTIONS, CONF_RECIPIENTS: recipients},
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
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        current = {**DEFAULT_OPTIONS, **self.config_entry.options}
        if user_input is not None:
            url = str(user_input.get(CONF_BASE_URL) or "").strip().rstrip("/")
            if url and not re.match(r"^https?://[^\s/]+(:\d+)?$", url):
                errors[CONF_BASE_URL] = "invalid_url"
            else:
                return self.async_create_entry(
                    data={
                        CONF_BASE_URL: url,
                        CONF_LANGUAGE: ""
                        if user_input.get(CONF_LANGUAGE) in (None, "", "auto")
                        else user_input[CONF_LANGUAGE],
                        CONF_RECIPIENTS: list(user_input.get(CONF_RECIPIENTS) or []),
                        CONF_PANEL_TITLE: str(user_input.get(CONF_PANEL_TITLE) or "").strip(),
                        CONF_PANEL_ICON: user_input.get(CONF_PANEL_ICON) or DEFAULT_ICON,
                    }
                )
            current = {**current, **user_input}
        services = notify_services(self.hass)
        choices = sorted(set(services) | set(current.get(CONF_RECIPIENTS) or []))
        schema = vol.Schema(
            {
                vol.Optional(
                    CONF_BASE_URL, description={"suggested_value": current[CONF_BASE_URL]}
                ): selector.TextSelector(selector.TextSelectorConfig(type=selector.TextSelectorType.URL)),
                vol.Optional(CONF_LANGUAGE, default=current[CONF_LANGUAGE] or "auto"): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=["auto", "de", "en"],
                        translation_key="language",
                        mode=selector.SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Optional(CONF_RECIPIENTS, default=list(current[CONF_RECIPIENTS] or [])): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=choices, multiple=True, mode=selector.SelectSelectorMode.DROPDOWN
                    )
                ),
                vol.Optional(
                    CONF_PANEL_TITLE, description={"suggested_value": current[CONF_PANEL_TITLE]}
                ): selector.TextSelector(),
                vol.Optional(
                    CONF_PANEL_ICON, default=current[CONF_PANEL_ICON] or DEFAULT_ICON
                ): selector.IconSelector(),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
