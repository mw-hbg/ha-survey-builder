"""Survey Builder – build surveys in Home Assistant, publish them and evaluate the answers."""

from __future__ import annotations

import logging
import os
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, webhook, websocket_api
from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED, EVENT_HOMEASSISTANT_STOP
from homeassistant.core import Event, HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ConfigEntryNotReady, Unauthorized
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from . import core
from .const import (
    CARD_FILE,
    CONF_BASE_URL,
    CONF_LANGUAGE,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    CONF_WEBHOOK_ID,
    DATA_FOLDER,
    DEFAULT_ICON,
    DEFAULT_OPTIONS,
    DOMAIN,
    FRONTEND_URL_BASE,
    OLD_CARD_RESOURCE,
    OLD_PYSCRIPT_SERVICE,
    OLD_SHORTLINK_DOMAIN,
    PANEL_ELEMENT,
    PANEL_FILE,
    PANEL_URL,
    PUBLIC_FOLDER,
    TEMPLATE_FILE,
)
from .runtime import ACTIONS, PAGE_ONLY_ACTIONS, Runtime, export_folder
from .views import ExportView, ShortLinkView

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

DATA_VIEWS = f"{DOMAIN}_views"
DATA_STATIC = f"{DOMAIN}_static"
DATA_PANEL = f"{DOMAIN}_panel"

SERVICE_MANAGE = "manage"
SERVICE_BUILD = "build"

MANAGE_SCHEMA = vol.Schema(
    {
        vol.Required("action"): vol.In([a for a in ACTIONS if a not in PAGE_ONLY_ACTIONS]),
        vol.Optional("survey_id"): cv.string,
        vol.Optional("data"): vol.Any(dict, list),
        vol.Optional("status"): cv.string,
        vol.Optional("answer_id"): cv.string,
        vol.Optional("base_rev"): vol.Any(cv.string, int),
    }
)
BUILD_SCHEMA = vol.Schema({vol.Required("survey_id"): cv.string, vol.Required("changes"): list})


def merged_options(entry: ConfigEntry) -> dict:
    return {key: entry.options.get(key, default) for key, default in DEFAULT_OPTIONS.items()}


def page_language(hass: HomeAssistant, options: dict) -> str:
    if options.get(CONF_LANGUAGE) in ("de", "en"):
        return options[CONF_LANGUAGE]
    return "de" if (hass.config.language or "").startswith("de") else "en"


def base_url(hass: HomeAssistant, options: dict) -> str:
    """Public address: own option, otherwise Home Assistant's external URL (empty = relative links)."""
    if options.get(CONF_BASE_URL):
        return str(options[CONF_BASE_URL]).rstrip("/")
    try:
        return get_url(hass, allow_internal=False, allow_ip=True, prefer_external=True).rstrip("/")
    except NoURLAvailableError:
        return ""


def panel_title(hass: HomeAssistant, options: dict) -> str:
    if options.get(CONF_PANEL_TITLE):
        return str(options[CONF_PANEL_TITLE])
    return "Umfragen" if (hass.config.language or "").startswith("de") else "Surveys"


# --------------------------------------------------------------------------- setup


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """API, services and HTTP routes are registered once; they only work while an entry is loaded."""
    websocket_api.async_register_command(hass, ws_call)

    short = ShortLinkView(
        hass.config.path(DATA_FOLDER, "kurzlinks.json"), hass.config.path(DATA_FOLDER, "kurzlink_klicks.json")
    )
    hass.http.register_view(short)
    hass.http.register_view(ExportView(export_folder()))
    hass.data[DATA_VIEWS] = short

    async def _manage(call: ServiceCall) -> ServiceResponse:
        runtime = await _runtime_for_service(hass, call)
        data = call.data
        return await runtime.async_call(
            data["action"],
            {
                "id": data.get("survey_id"),
                "daten": data.get("data"),
                "status": data.get("status"),
                "antwort_id": data.get("answer_id"),
                "basis": data.get("base_rev"),
            },
        )

    async def _build(call: ServiceCall) -> ServiceResponse:
        runtime = await _runtime_for_service(hass, call)
        return await runtime.async_call(
            "baukasten", {"id": call.data["survey_id"], "aenderungen": call.data["changes"]}
        )

    hass.services.async_register(DOMAIN, SERVICE_MANAGE, _manage, MANAGE_SCHEMA, SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, SERVICE_BUILD, _build, BUILD_SCHEMA, SupportsResponse.OPTIONAL)
    return True


async def _runtime_for_service(hass: HomeAssistant, call: ServiceCall) -> Runtime:
    """Only administrators (and automations/scripts without a user) may use the services."""
    if call.context.user_id:
        user = await hass.auth.async_get_user(call.context.user_id)
        if user is None or not user.is_admin or not user.is_active:
            raise Unauthorized(context=call.context)
    runtime: Runtime | None = hass.data.get(DOMAIN)
    if runtime is None:
        raise ConfigEntryNotReady("Survey Builder is not set up")
    return runtime


def _prepare_folders(hass: HomeAssistant) -> None:
    os.makedirs(hass.config.path(DATA_FOLDER), exist_ok=True)
    os.makedirs(hass.config.path(*PUBLIC_FOLDER), exist_ok=True)
    os.makedirs(export_folder(), mode=0o700, exist_ok=True)


def _local_served(hass: HomeAssistant) -> bool:
    """Does Home Assistant serve /local? Only if www/ existed when it started."""
    try:
        for resource in hass.http.app.router.resources():
            if getattr(resource, "canonical", "") in ("/local", "/local/umfragen"):
                return True
    except AttributeError:
        return True
    return False


async def _register_frontend(hass: HomeAssistant, version: str) -> None:
    if not hass.data.get(DATA_STATIC):
        folder = os.path.join(os.path.dirname(__file__), "frontend")
        paths = [StaticPathConfig(FRONTEND_URL_BASE, folder, cache_headers=False)]
        if not _local_served(hass):
            # New installation without a www folder at start: serve the public pages ourselves.
            paths.append(StaticPathConfig("/local/umfragen", hass.config.path(*PUBLIC_FOLDER), cache_headers=False))
        await hass.http.async_register_static_paths(paths)
        hass.data[DATA_STATIC] = True
    url = f"{FRONTEND_URL_BASE}/{CARD_FILE}?v={version}"
    add_extra_js_url(hass, url)
    hass.data[f"{DOMAIN}_js"] = url


async def _register_panel(hass: HomeAssistant, options: dict, version: str, card: dict) -> None:
    signature = (panel_title(hass, options), options.get(CONF_PANEL_ICON) or DEFAULT_ICON, version, repr(card))
    panels = hass.data.get("frontend_panels", {})
    if hass.data.get(DATA_PANEL) == signature and PANEL_URL in panels:
        return
    if PANEL_URL in panels:
        frontend.async_remove_panel(hass, PANEL_URL)
    hass.data[DATA_PANEL] = signature
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title=panel_title(hass, options),
        sidebar_icon=options.get(CONF_PANEL_ICON) or DEFAULT_ICON,
        module_url=f"{FRONTEND_URL_BASE}/{PANEL_FILE}?v={version}",
        require_admin=True,
        config={"version": version, "card": card},
    )


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    integration = await async_get_integration(hass, DOMAIN)
    version = str(integration.version)
    options = merged_options(entry)
    webhook_id = entry.data[CONF_WEBHOOK_ID]

    # The former Pyscript setup used the same webhook: while it is still active, wait.
    if webhook_id in hass.data.get(webhook.DOMAIN, {}):
        _issue(hass, "webhook_in_use", True)
        raise ConfigEntryNotReady("The webhook is still used by the former setup")
    _issue(hass, "webhook_in_use", False)

    await hass.async_add_executor_job(_prepare_folders, hass)
    language = page_language(hass, options)
    cfg = core.Einstellungen(
        basis=hass.config.config_dir,
        vorlage=os.path.join(os.path.dirname(__file__), TEMPLATE_FILE),
        webhook_id=webhook_id,
        basis_url=base_url(hass, options),
        zeitzone=str(hass.config.time_zone or "UTC"),
        sprache=language,
        export_ordner=export_folder(),
    )
    runtime = Runtime(hass, cfg, entry, version)
    runtime.card_config = {"basis_url": cfg.basis_url, "sprache": language}
    hass.data[DOMAIN] = runtime
    entry.runtime_data = runtime

    webhook.async_register(
        hass,
        DOMAIN,
        "Survey Builder",
        webhook_id,
        runtime.async_handle_webhook,
        local_only=False,
        allowed_methods=["POST"],
    )
    entry.async_on_unload(lambda: webhook.async_unregister(hass, webhook_id))

    short: ShortLinkView = hass.data[DATA_VIEWS]
    short.language = language
    await hass.async_add_executor_job(short.load_clicks)
    short.active = True

    async def _save_clicks(_now=None) -> None:
        if short.changed:
            await hass.async_add_executor_job(short.save_clicks)

    async def _tick(now=None) -> None:
        await _save_clicks()
        await runtime.async_cleanup()

    entry.async_on_unload(async_track_time_interval(hass, _save_clicks, timedelta(minutes=2)))
    entry.async_on_unload(async_track_time_interval(hass, _tick, timedelta(minutes=10)))

    async def _stop(_event: Event) -> None:
        await _save_clicks()

    entry.async_on_unload(_listen_once(hass, EVENT_HOMEASSISTANT_STOP, _stop))

    await _register_frontend(hass, version)
    await _register_panel(hass, options, version, runtime.card_config)
    await runtime.async_cleanup()

    # Parts of the former setup that are still active (they would answer instead of us)
    async def _check(_event: Event | None = None) -> None:
        await async_check_old_setup(hass)

    if hass.is_running:
        await _check()
    else:
        entry.async_on_unload(_listen_once(hass, EVENT_HOMEASSISTANT_STARTED, _check))
    entry.async_on_unload(async_track_time_interval(hass, _check, timedelta(minutes=10)))

    return True


def _listen_once(hass: HomeAssistant, event_type: str, action) -> Callable[[], None]:
    """Like bus.async_listen_once, but removing the listener after it has fired is not an error."""
    state = {"fired": False}

    async def _run(event: Event) -> None:
        state["fired"] = True
        await action(event)

    remove = hass.bus.async_listen_once(event_type, _run)

    def _unsub() -> None:
        if not state["fired"]:
            remove()

    return _unsub


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Short links answer 404 and the API refuses while unloaded; the data stays untouched."""
    short: ShortLinkView | None = hass.data.get(DATA_VIEWS)
    if short is not None:
        short.active = False
        if short.changed:
            await hass.async_add_executor_job(short.save_clicks)
    hass.data.pop(DOMAIN, None)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Removing the integration keeps all surveys, answers and pages (folder umfragen and www/umfragen)."""
    if PANEL_URL in hass.data.get("frontend_panels", {}):
        frontend.async_remove_panel(hass, PANEL_URL)
    hass.data.pop(DATA_PANEL, None)
    if url := hass.data.pop(f"{DOMAIN}_js", None):
        remove_extra_js_url(hass, url)
    for issue in ("webhook_in_use", "old_pyscript", "old_shortlinks", "old_card"):
        _issue(hass, issue, False)


# --------------------------------------------------------------------------- former setup


@callback
def _issue(hass: HomeAssistant, key: str, active: bool, placeholders: dict | None = None) -> None:
    if active:
        ir.async_create_issue(
            hass,
            DOMAIN,
            key,
            is_fixable=False,
            severity=ir.IssueSeverity.ERROR if key == "webhook_in_use" else ir.IssueSeverity.WARNING,
            translation_key=key,
            translation_placeholders=placeholders,
        )
    else:
        ir.async_delete_issue(hass, DOMAIN, key)


async def _old_card_resource(hass: HomeAssistant) -> bool:
    try:
        lovelace = hass.data.get("lovelace")
        resources = getattr(lovelace, "resources", None)
        if resources is None:
            return False
        if hasattr(resources, "async_load") and not getattr(resources, "loaded", True):
            await resources.async_load()
            resources.loaded = True
        return any(OLD_CARD_RESOURCE in str(item.get("url", "")) for item in resources.async_items())
    except Exception:  # noqa: BLE001 – only a hint, never an error
        return False


async def async_check_old_setup(hass: HomeAssistant) -> None:
    _issue(hass, "old_pyscript", hass.services.has_service(*OLD_PYSCRIPT_SERVICE))
    _issue(hass, "old_shortlinks", OLD_SHORTLINK_DOMAIN in hass.config.components)
    _issue(hass, "old_card", await _old_card_resource(hass))


# --------------------------------------------------------------------------- websocket


@websocket_api.websocket_command(
    {
        vol.Required("type"): "survey_builder/call",
        vol.Required("aktion"): vol.In(ACTIONS),
        vol.Optional("umfrage_id"): vol.Any(None, str),
        vol.Optional("daten"): vol.Any(None, dict, list),
        vol.Optional("status"): vol.Any(None, str),
        vol.Optional("antwort_id"): vol.Any(None, str),
        vol.Optional("basis"): vol.Any(None, str, int),
        vol.Optional("aenderungen"): vol.Any(None, list),
        vol.Optional("upload_id"): vol.Any(None, str),
        vol.Optional("endung"): vol.Any(None, str),
        vol.Optional("teil"): vol.Any(None, int),
        vol.Optional("letzter"): vol.Any(None, bool),
        vol.Optional("daten_b64"): vol.Any(None, str),
        vol.Optional("wieder_oeffnen"): vol.Any(None, bool),
        vol.Optional("ziel"): vol.Any(None, str),
        vol.Optional("stern"): vol.Any(None, bool),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_call(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """All actions of the sidebar page. Websocket messages are not written to the recorder."""
    runtime: Runtime | None = hass.data.get(DOMAIN)
    if runtime is None:
        connection.send_error(msg["id"], "not_loaded", "Survey Builder is not loaded")
        return
    action = msg["aktion"]
    if action == "hochladen":
        args = {
            "id": msg.get("umfrage_id"),
            "upload_id": msg.get("upload_id"),
            "endung": msg.get("endung"),
            "teil": msg.get("teil") or 0,
            "letzter": bool(msg.get("letzter")),
            "daten": msg.get("daten_b64"),
        }
    elif action == "baukasten":
        args = {"id": msg.get("umfrage_id"), "aenderungen": msg.get("aenderungen")}
    elif action == "ziel_stern":
        args = {"id": msg.get("ziel"), "stern": bool(msg.get("stern"))}
    else:
        args = {"id": msg.get("umfrage_id"), **{k: msg.get(k) for k in ("daten", "status", "antwort_id", "basis")}}
        if msg.get("wieder_oeffnen"):
            args["wieder_oeffnen"] = True
    result = await runtime.async_call(action, args)
    connection.send_result(msg["id"], result)
