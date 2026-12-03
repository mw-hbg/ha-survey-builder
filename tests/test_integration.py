"""Survey Builder with a real Home Assistant: API, public answers, short links, exports, notifications."""

from __future__ import annotations

import base64
import json
import os

from homeassistant.components import webhook
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import issue_registry as ir
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.survey_builder.const import DOMAIN, PANEL_URL

from .conftest import WEBHOOK_ID, setup_integration

SURVEY = {
    "titel": "Sommerfest",
    "farbe": "#009ac7",
    "benachrichtigung": ["phone"],
    "max_antworten": 2,
    "karten": [
        {"id": "name", "typ": "kurztext", "titel": "Name", "pflicht": True},
        {
            "id": "essen",
            "typ": "auswahl",
            "titel": "Essen",
            "optionen": [{"id": "a", "text": "Pizza"}, {"id": "b", "text": "Pasta"}],
        },
    ],
}


async def ws(client, **msg) -> dict:
    await client.send_json_auto_id({"type": "survey_builder/call", **msg})
    response = await client.receive_json()
    assert response["success"], response
    return response["result"]


async def publish(hass, client) -> dict:
    created = await ws(client, aktion="neu", daten=SURVEY)
    assert created["erfolg"], created
    sid = created["umfrage"]["id"] if "umfrage" in created else created["id"]
    published = await ws(client, aktion="veroeffentlichen", umfrage_id=sid)
    assert published["erfolg"], published
    survey = (await ws(client, aktion="lesen", umfrage_id=sid))["umfrage"]
    return survey


async def test_setup_panel_and_list(hass: HomeAssistant, hass_ws_client) -> None:
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.LOADED
    panel = hass.data["frontend_panels"][PANEL_URL]
    assert panel.require_admin is True
    assert os.path.isdir(hass.config.path("umfragen"))
    assert os.path.isdir(hass.config.path("www", "umfragen"))
    client = await hass_ws_client(hass)
    result = await ws(client, aktion="liste")
    assert result["erfolg"] and result["umfragen"] == [] and result["vorlage_da"] is True
    assert result["kurzlinks_aktiv"] is True


async def test_non_admin_is_refused(hass: HomeAssistant, hass_ws_client, hass_admin_user) -> None:
    await setup_integration(hass)
    hass_admin_user.groups = []
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "survey_builder/call", "aktion": "liste"})
    response = await client.receive_json()
    assert not response["success"] and response["error"]["code"] == "unauthorized"


async def test_publish_answer_and_notify(hass: HomeAssistant, hass_ws_client, hass_client_no_auth) -> None:
    calls = async_mock_service(hass, "notify", "phone")
    await setup_integration(hass, recipients=["phone"])
    client = await hass_ws_client(hass)
    survey = await publish(hass, client)
    token = survey["token"]
    page = hass.config.path("www", "umfragen", token + ".html")
    data = json.loads(open(hass.config.path("www", "umfragen", token + ".json"), encoding="utf-8").read())
    assert os.path.isfile(page)
    assert data["webhook"] == "/api/webhook/" + WEBHOOK_ID
    assert data["sprache"] == "en"

    http = await hass_client_no_auth()
    answer = {"u": token, "t": 5000, "r": "0123456789abcdef", "a": {"name": "Anna", "essen": {"o": ["a"]}}}
    response = await http.post("/api/webhook/" + WEBHOOK_ID, json=answer)
    assert response.status == 200
    await hass.async_block_till_done()
    receipt = json.loads(
        open(hass.config.path("www", "umfragen", "q", "0123456789abcdef.json"), encoding="utf-8").read()
    )
    assert receipt["ok"] is True
    results = await ws(client, aktion="ergebnisse", umfrage_id=survey["id"])
    assert len(results["antworten"]) == 1
    assert len(calls) == 1
    call: ServiceCall = calls[0]
    assert call.data["title"] == "New answer: Sommerfest"
    assert "1 answer in total" in call.data["message"]
    assert call.data["data"]["url"] == "/" + PANEL_URL

    # spam brakes: too fast, hidden field, missing required question
    for bad in ({**answer, "t": 100}, {**answer, "website": "x"}, {**answer, "a": {"essen": {"o": ["b"]}}}):
        await http.post("/api/webhook/" + WEBHOOK_ID, json=bad)
    await hass.async_block_till_done()
    assert len((await ws(client, aktion="ergebnisse", umfrage_id=survey["id"]))["antworten"]) == 1


async def test_short_links(hass: HomeAssistant, hass_ws_client, hass_client_no_auth) -> None:
    await setup_integration(hass)
    client = await hass_ws_client(hass)
    survey = await publish(hass, client)
    http = await hass_client_no_auth()
    response = await http.get("/" + survey["kurz"], allow_redirects=False)
    assert response.status == 302
    assert response.headers["Location"] == f"/local/umfragen/{survey['token']}.html"

    made = await ws(
        client, aktion="link_neu", daten={"ziel": "https://example.org/x", "code": "test1", "passwort": "geheim"}
    )
    assert made["erfolg"], made
    response = await http.get("/test1", allow_redirects=False)
    assert response.status == 200 and "Password required" in await response.text()
    response = await http.post("/test1", data={"pw": "falsch"}, allow_redirects=False)
    assert response.status == 403
    response = await http.post("/test1", data={"pw": "geheim"}, allow_redirects=False)
    assert response.status == 303 and response.headers["Location"] == "https://example.org/x"
    response = await http.get("/nope9", allow_redirects=False)
    assert response.status == 404
    # Home Assistant's own pages have no digit and are never taken
    response = await http.get("/lovelace", allow_redirects=False)
    assert "umfragen" not in response.headers.get("Location", "")


async def test_export_for_the_app(hass: HomeAssistant, hass_ws_client, hass_client, hass_client_no_auth) -> None:
    await setup_integration(hass)
    client = await hass_ws_client(hass)
    start = await ws(client, aktion="export_start", daten={"name": "Sommerfest – Ergebnisse.pdf"})
    assert start["erfolg"] and start["webhook"] == "/api/webhook/" + WEBHOOK_ID
    pdf = b"%PDF-1.4\n%test\n"
    anon = await hass_client_no_auth()
    await anon.post(start["webhook"], json={"x": start["schluessel"], "d": base64.b64encode(pdf).decode()})
    await hass.async_block_till_done()
    status = await ws(client, aktion="export_status", daten={"schluessel": start["schluessel"]})
    assert status["fertig"] and status["pfad"].startswith("/api/survey_builder/export/")
    assert status["pfad"].endswith("/Sommerfest - Ergebnisse.pdf")
    # a second upload with the same key is ignored
    await anon.post(
        start["webhook"], json={"x": start["schluessel"], "d": base64.b64encode(b"%PDF-1.4 other").decode()}
    )

    response = await anon.get(status["pfad"])
    assert response.status == 401
    await client.send_json_auto_id({"type": "auth/sign_path", "path": status["pfad"], "expires": 600})
    signed = (await client.receive_json())["result"]["path"]
    response = await anon.get(signed)
    assert response.status == 200
    assert await response.read() == pdf
    assert response.headers["Content-Type"] == "application/pdf"
    authed = await hass_client()
    response = await authed.get("/api/survey_builder/export/" + "0" * 32 + "/x.pdf")
    assert response.status == 404
    response = await authed.get(status["pfad"].rsplit("/", 1)[0] + "/..%2Fx.pdf")
    assert response.status in (400, 404)


async def test_upload_image(hass: HomeAssistant, hass_ws_client) -> None:
    await setup_integration(hass)
    client = await hass_ws_client(hass)
    created = await ws(client, aktion="neu", daten=SURVEY)
    sid = created["umfrage"]["id"] if "umfrage" in created else created["id"]
    png = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
    result = await ws(
        client,
        aktion="hochladen",
        umfrage_id=sid,
        upload_id="0123456789abcdef",
        endung="png",
        teil=0,
        letzter=True,
        daten_b64=base64.b64encode(png).decode(),
    )
    assert result["erfolg"], result
    assert result["url"].startswith("/local/umfragen/medien/")
    assert os.path.isfile(hass.config.path("www", result["url"][len("/local/") :]))


async def test_services(hass: HomeAssistant, hass_read_only_user) -> None:
    await setup_integration(hass)
    result = await hass.services.async_call(
        DOMAIN, "manage", {"action": "neu", "data": SURVEY}, blocking=True, return_response=True
    )
    sid = result["umfrage"]["id"] if "umfrage" in result else result["id"]
    built = await hass.services.async_call(
        DOMAIN,
        "build",
        {"survey_id": sid, "changes": [{"op": "hinzufuegen", "karte": {"typ": "sterne", "titel": "Wie war's?"}}]},
        blocking=True,
        return_response=True,
    )
    assert built["erfolg"], built
    import pytest
    from homeassistant.core import Context
    from homeassistant.exceptions import Unauthorized

    with pytest.raises(Unauthorized):
        await hass.services.async_call(
            DOMAIN,
            "manage",
            {"action": "liste"},
            blocking=True,
            return_response=True,
            context=Context(user_id=hass_read_only_user.id),
        )


async def test_waits_for_former_webhook(hass: HomeAssistant) -> None:
    from homeassistant.setup import async_setup_component

    assert await async_setup_component(hass, "webhook", {})

    async def old(hass, webhook_id, request):
        return None

    webhook.async_register(hass, "pyscript", "old", WEBHOOK_ID, old)
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.SETUP_RETRY
    assert ir.async_get(hass).async_get_issue(DOMAIN, "webhook_in_use")
    webhook.async_unregister(hass, WEBHOOK_ID)
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert ir.async_get(hass).async_get_issue(DOMAIN, "webhook_in_use") is None


async def test_unload_keeps_data_and_disables_links(hass: HomeAssistant, hass_ws_client, hass_client_no_auth) -> None:
    entry = await setup_integration(hass)
    client = await hass_ws_client(hass)
    survey = await publish(hass, client)
    await hass.config_entries.async_unload(entry.entry_id)
    http = await hass_client_no_auth()
    assert (await http.get("/" + survey["kurz"], allow_redirects=False)).status == 404
    assert os.path.isfile(hass.config.path("umfragen", survey["id"], "umfrage.json"))
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert (await http.get("/" + survey["kurz"], allow_redirects=False)).status == 302
