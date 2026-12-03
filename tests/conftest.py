"""Test fixtures (real Home Assistant via pytest-homeassistant-custom-component)."""

from __future__ import annotations

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.survey_builder.const import CONF_WEBHOOK_ID, DEFAULT_OPTIONS, DOMAIN

WEBHOOK_ID = "survey_builder_test0123456789abcdef"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture(autouse=True)
def own_config_dir(hass: HomeAssistant, tmp_path):
    """Every test gets its own configuration folder (surveys live there)."""
    hass.config.config_dir = str(tmp_path)


async def setup_integration(hass: HomeAssistant, webhook_id: str = WEBHOOK_ID, **options) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Survey Builder",
        data={CONF_WEBHOOK_ID: webhook_id},
        options={**DEFAULT_OPTIONS, **options},
    )
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry
