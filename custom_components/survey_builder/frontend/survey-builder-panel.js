// Survey Builder – sidebar page. Hosts the builder card (umfragen-card.js, loaded by the
// integration on every page) with the settings of the integration (panel.config.card).

const TITLES = { de: "Umfragen", en: "Surveys" };
// Same URL (with ?v=<version>) as the integration's extra module, so the card is loaded only once.
const CARD_URL = new URL("umfragen-card.js" + new URL(import.meta.url).search, import.meta.url).href;
import(CARD_URL);

class SurveyBuilderPanel extends HTMLElement {
  set hass(hass) {
    this._hass = hass;
    this._render();
    if (this._card) this._card.hass = hass;
    if (this._menu) this._menu.hass = hass;
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
    if (this._bar) this._bar.classList.toggle("narrow", !!narrow);
  }

  set panel(panel) {
    this._panel = panel;
    this._render();
  }

  _render() {
    if (this._built || !this._hass || !this._panel) return;
    this._built = true;
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      :host { display: block; height: 100%; background: var(--primary-background-color); }
      .bar { display: flex; align-items: center; gap: 4px; height: var(--header-height, 56px); padding: 0 12px;
        box-sizing: border-box; background: var(--app-header-background-color, var(--primary-color));
        color: var(--app-header-text-color, var(--text-primary-color, #fff));
        border-bottom: var(--app-header-border-bottom, none); font-size: 20px; }
      .bar:not(.narrow) ha-menu-button { display: none; }
      .title { margin-left: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .content { padding: 16px; max-width: 1100px; margin: 0 auto; box-sizing: border-box; }
      @media (max-width: 600px) { .content { padding: 8px; } }
    `;
    this._bar = document.createElement("div");
    this._bar.className = "bar" + (this._narrow ? " narrow" : "");
    this._menu = document.createElement("ha-menu-button");
    this._menu.hass = this._hass;
    this._menu.narrow = this._narrow;
    const title = document.createElement("div");
    title.className = "title";
    const lang = String((this._hass.locale && this._hass.locale.language) || this._hass.language || "en").split("-")[0];
    title.textContent = this._panel.title || TITLES[lang] || TITLES.en;
    this._bar.append(this._menu, title);
    const content = document.createElement("div");
    content.className = "content";
    root.append(style, this._bar, content);
    customElements.whenDefined("umfragen-card").then(() => {
      const card = document.createElement("umfragen-card");
      card.setConfig(Object.assign({}, (this._panel.config && this._panel.config.card) || {}));
      card.hass = this._hass;
      this._card = card;
      content.append(card);
    });
  }
}

if (!customElements.get("survey-builder-panel")) customElements.define("survey-builder-panel", SurveyBuilderPanel);
