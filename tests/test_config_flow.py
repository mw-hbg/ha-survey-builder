"""Set-up (with take-over of existing surveys) and options."""

from __future__ import annotations

import json
import os

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.survey_builder.const import CONF_RECIPIENTS, CONF_WEBHOOK_ID, DOMAIN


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
    assert result["options"][CONF_RECIPIENTS] == ["anna"]


async def test_options(hass: HomeAssistant) -> None:
    from .conftest import setup_integration

    async_mock_service(hass, "notify", "phone")
    entry = await setup_integration(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    bad = await hass.config_entries.options.async_configure(result["flow_id"], {"base_url": "nonsense with space"})
    assert bad["errors"] == {"base_url": "invalid_url"}
    done = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {
            "base_url": "https://example.org/",
            "language": "de",
            "recipients": ["phone"],
            "panel_title": "Polls",
            "panel_icon": "mdi:poll",
        },
    )
    assert done["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.options["base_url"] == "https://example.org"
    runtime = hass.data[DOMAIN]
    assert runtime.cfg.sprache == "de" and runtime.cfg.basis_url == "https://example.org"
    assert runtime.card_config["personen"] == [{"id": "phone", "entity": ""}]
    assert hass.data["frontend_panels"]["survey-builder"].sidebar_title == "Polls"
