"""Set-up (with take-over of existing surveys) and options."""

from __future__ import annotations

import json
import os

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.survey_builder.const import CONF_NOTIFY, CONF_WEBHOOK_ID, DOMAIN


async def test_new_installation(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "http", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "user"
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"][CONF_WEBHOOK_ID].startswith("survey_builder_")
    # only one entry
    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert again["type"] is FlowResultType.ABORT


async def test_takeover_of_existing_surveys(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "http", {})
    async_mock_service(hass, "notify", "anna")
    os.makedirs(hass.config.path("umfragen", "0123456789ab"))
    with open(hass.config.path("umfragen", "0123456789ab", "umfrage.json"), "w", encoding="utf-8") as file:
        json.dump({"id": "0123456789ab", "entwurf": {"benachrichtigung": ["anna", "weg"]}}, file)
    os.makedirs(hass.config.path("www", "umfragen"))
    with open(hass.config.path("www", "umfragen", "0123456789abcdef0123.json"), "w", encoding="utf-8") as file:
        json.dump({"webhook": "/api/webhook/umfrage_old0123456789"}, file)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["step_id"] == "takeover"
    assert result["description_placeholders"]["surveys"] == "1"
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"][CONF_WEBHOOK_ID] == "umfrage_old0123456789"
    assert result["options"][CONF_NOTIFY] == {"hidden": [], "shown": [], "names": {}, "starred": []}


async def test_takeover_webhook_from_old_code_when_all_surveys_closed(hass: HomeAssistant) -> None:
    """Closed public pages carry no webhook – the id of the former Pyscript file is used then."""
    assert await async_setup_component(hass, "http", {})
    os.makedirs(hass.config.path("umfragen", "0123456789ab"))
    with open(hass.config.path("umfragen", "0123456789ab", "umfrage.json"), "w", encoding="utf-8") as file:
        json.dump({"id": "0123456789ab", "entwurf": {}}, file)
    os.makedirs(hass.config.path("pyscript"))
    with open(hass.config.path("pyscript", "umfragen.py"), "w", encoding="utf-8") as file:
        file.write('"""old"""\nWEBHOOK_ID = "umfrage_fromoldfile01"\n')
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["data"][CONF_WEBHOOK_ID] == "umfrage_fromoldfile01"


async def test_takeover_of_saved_settings(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "http", {})
    os.makedirs(hass.config.path("umfragen"))
    saved = {
        "base_url": "https://example.org",
        "language": "de",
        "panel_title": "Polls",
        "notify": {"hidden": ["x"], "names": {"anna": "Anna privat"}, "starred": ["anna"]},
    }
    with open(hass.config.path("umfragen", "einstellungen.json"), "w", encoding="utf-8") as file:
        json.dump(saved, file)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["options"]["base_url"] == "https://example.org"
    assert result["options"]["panel_title"] == "Polls"
    assert result["options"][CONF_NOTIFY]["names"] == {"anna": "Anna privat"}
    assert result["options"][CONF_NOTIFY]["starred"] == ["anna"]


async def test_options_flow_only_points_to_the_page(hass: HomeAssistant) -> None:
    from .conftest import setup_integration

    entry = await setup_integration(hass, base_url="https://example.org")
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "init"
    done = await hass.config_entries.options.async_configure(result["flow_id"], {})
    assert done["type"] is FlowResultType.CREATE_ENTRY
    assert entry.options["base_url"] == "https://example.org"
