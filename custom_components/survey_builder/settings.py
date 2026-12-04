"""Survey Builder – settings (validation, copy in the data folder) and push targets."""

from __future__ import annotations

import json
import os
import re
from typing import Any

from homeassistant.core import HomeAssistant

from .const import (
    CONF_BASE_URL,
    CONF_LANGUAGE,
    CONF_NOTIFY,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    DATA_FOLDER,
    DEFAULT_ICON,
    DEFAULT_OPTIONS,
    SETTINGS_FILE,
)

URL_RE = re.compile(r"^https?://[^\s/]+(:\d+)?$")
ICON_RE = re.compile(r"^[a-z0-9-]+:[a-z0-9-]+$")
TARGET_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")
# Services of the notify domain that are no targets of their own (generic helper of the notify entities)
HIDDEN_SERVICES = {"send_message"}
MAX_ENTRIES = 300


class SettingsError(ValueError):
    """A setting is not valid; the message is shown to the administrator."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field


def _ids(value: Any) -> list[str]:
    out: list[str] = []
    if isinstance(value, list):
        for item in value[:MAX_ENTRIES]:
            if isinstance(item, str) and TARGET_RE.match(item) and item not in out:
                out.append(item)
    return out


def sanitize_notify(value: Any) -> dict:
    value = value if isinstance(value, dict) else {}
    names: dict[str, str] = {}
    raw = value.get("names") if isinstance(value.get("names"), dict) else {}
    for key, name in list(raw.items())[:MAX_ENTRIES]:
        if isinstance(key, str) and TARGET_RE.match(key) and isinstance(name, str) and name.strip():
            names[key] = name.strip()[:40]
    return {
        "hidden": _ids(value.get("hidden")),
        "shown": _ids(value.get("shown")),
        "names": names,
        "starred": _ids(value.get("starred")),
    }


def sanitize(data: Any, current: dict | None = None) -> dict:
    """Validated options. Missing keys keep their current value."""
    current = current or {}
    base = {key: current.get(key, default) for key, default in DEFAULT_OPTIONS.items()}
    data = data if isinstance(data, dict) else {}
    out = dict(base)
    if CONF_BASE_URL in data:
        url = str(data[CONF_BASE_URL] or "").strip().rstrip("/")
        if url and not URL_RE.match(url):
            raise SettingsError(CONF_BASE_URL, "invalid_url")
        out[CONF_BASE_URL] = url
    if CONF_LANGUAGE in data:
        lang = data[CONF_LANGUAGE]
        if lang in (None, "", "auto"):
            lang = ""
        if lang not in ("", "de", "en"):
            raise SettingsError(CONF_LANGUAGE, "invalid_language")
        out[CONF_LANGUAGE] = lang
    if CONF_PANEL_TITLE in data:
        out[CONF_PANEL_TITLE] = str(data[CONF_PANEL_TITLE] or "").strip()[:40]
    if CONF_PANEL_ICON in data:
        icon = str(data[CONF_PANEL_ICON] or "").strip() or DEFAULT_ICON
        if not ICON_RE.match(icon):
            raise SettingsError(CONF_PANEL_ICON, "invalid_icon")
        out[CONF_PANEL_ICON] = icon
    if CONF_NOTIFY in data:
        out[CONF_NOTIFY] = sanitize_notify(data[CONF_NOTIFY])
    else:
        out[CONF_NOTIFY] = sanitize_notify(out.get(CONF_NOTIFY))
    return out


# ----------------------------------------------------------------- copy in the data folder


def _file(config_dir: str) -> str:
    return os.path.join(config_dir, DATA_FOLDER, SETTINGS_FILE)


def load_file(config_dir: str) -> dict:
    """Settings saved by an earlier installation (empty if none, or if the file is damaged)."""
    try:
        with open(_file(config_dir), encoding="utf-8") as file:
            data = json.load(file)
        return sanitize(data) if isinstance(data, dict) else {}
    except (OSError, ValueError, SettingsError):
        return {}


def save_file(config_dir: str, options: dict) -> None:
    """Keep a copy next to the surveys: removing and installing the integration again does not lose it."""
    path = _file(config_dir)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as file:
        json.dump({k: options.get(k) for k in DEFAULT_OPTIONS}, file, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


# ----------------------------------------------------------------------------- push targets


def person_for(hass: HomeAssistant, service: str) -> str:
    """Person that belongs to a notify service (for picture and name)."""
    if hass.states.get(f"person.{service}"):
        return f"person.{service}"
    if service.startswith("mobile_app_"):
        tracker = "device_tracker." + service[len("mobile_app_") :]
        for state in hass.states.async_all("person"):
            if tracker in (state.attributes.get("device_trackers") or []):
                return state.entity_id
    return ""


def _humanize(service: str) -> str:
    raw = service.removeprefix("mobile_app_").replace("_", " ").strip()
    return raw[:1].upper() + raw[1:]


def list_targets(hass: HomeAssistant, notify: dict | None) -> list[dict]:
    """All notify targets of Home Assistant: services (notify.<name>) and notify entities.

    The id of a service is its name, the id of an entity is its entity id (it contains a dot).
    """
    notify = sanitize_notify(notify)
    hidden, shown = set(notify["hidden"]), set(notify["shown"])
    names, starred = notify["names"], set(notify["starred"])
    targets: list[dict] = []
    for service in hass.services.async_services().get("notify", {}):
        if service in HIDDEN_SERVICES:
            continue
        person = person_for(hass, service)
        state = hass.states.get(person) if person else None
        default = str(state.attributes.get("friendly_name") or "") if state else ""
        targets.append(
            {"id": service, "art": "dienst", "person": person, "standard_name": default or _humanize(service)}
        )
    for state in hass.states.async_all("notify"):
        targets.append(
            {
                "id": state.entity_id,
                "art": "entitaet",
                "person": "",
                "standard_name": str(state.attributes.get("friendly_name") or state.entity_id),
            }
        )
    for target in targets:
        target["name"] = names.get(target["id"]) or target["standard_name"]
        # services are offered unless hidden; notify entities only when switched on
        target["sichtbar"] = target["id"] in shown if target["art"] == "entitaet" else target["id"] not in hidden
        target["stern"] = target["id"] in starred
    targets.sort(key=lambda t: (not t["stern"], t["name"].casefold(), t["id"]))
    return targets
