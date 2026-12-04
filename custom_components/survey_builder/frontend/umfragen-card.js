/*
 * Survey Builder – sidebar page and card (custom:umfragen-card / custom:survey-builder-card)
 * Part of the Home Assistant integration survey_builder (https://github.com/mw-hbg/ha-survey-builder).
 * The user interface is German; other languages come from i18n/<lang>.json (key = German text).
 *
 * Former header (Pyscript version):
 * Custom Card: Umfragen-Baukasten
 *
 * Liste aller Umfragen, Baukasten (Editor), Vorschau, Ergebnisse, Excel-, PDF- und JPG-Export.
 * Alle Daten kommen über die angemeldete HA-Verbindung von pyscript.umfrage_verwalten
 * bzw. pyscript.umfrage_hochladen. Diese Datei enthält nur Code, keine Daten.
 * Die Excel-Datei wird im Browser erzeugt und nie auf dem Server abgelegt.
 *
 * Nutzung: Seitenleiste „Umfragen“ der Integration, oder in einem Dashboard:
 *   type: custom:survey-builder-card
 *   basis_url: https://example.org          # optional, für die öffentlichen Links (Standard: diese Adresse)
 *
 * v1 (30.10.2026)
 * v2 (30.10.2026): Archiv und Papierkorb für Umfragen und Antworten – nichts wird direkt gelöscht
 * v3 (30.10.2026): Passwortschutz (Passwort im Klartext sichtbar in Liste, Editor und Link-Dialog)
 * v4 (30.10.2026): Farben wie Home Assistant (#009AC7 / #E7F3F9 / #FAFAFA)
 * v5 (30.10.2026): Korrekturen nach Durchsicht (Konflikterkennung, Neuladen beim Zurückkehren, Kleinigkeiten)
 * v6 (30.10.2026): Benachrichtigung je Umfrage, Kurzlink + QR-Code, Datum/Zahl/Raster/Seitenumbruch,
 *                  bedingte Fragen, Platzbegrenzung (gesamt und je Option), einmal pro Gerät, Video-Hinweis
 * v7 (31.10.2026): Farbwahl repariert (sprang beim Antippen von Beschriftung/Lücken auf Standard zurück)
 * v8 (31.10.2026): Symbol im Browser-Tab je Umfrage (Standard / Emoji / eigenes Bild), Vorschau beim Teilen
 * v10 (11.11.2026): Kurzlinks: eigene Kurzlinks (Ziel-Adresse, Zufalls- oder Wunschname), Liste aller
 *                   Kurzlinks (eigene + Umfragen) mit Klickzähler, Pausieren, Papierkorb
 *                   Rückgängig/Wiederherstellen im Editor, „Abbrechen“ (Änderungen seit dem Öffnen verwerfen),
 *                   „Veröffentlichte Fassung wiederherstellen“ in der Liste (mit Rückgängig)
 * v16 (03.12.2026): Einstellungen im Baukasten, alle Push-Ziele mit Stern und eigenem Namen, „Veröffentlichen und wieder öffnen“,
 *                  Export-Gruppe, Link-Dialog ohne automatisches Kopieren, QR-Bild mit Kurzlink (und Passwort)
 * v9 (01.11.2026): dunkles Design: helle Flächen (Bedingung, Push-Auswahl) aus Akzent + Karte gemischt,
 *                  Akzent-Schrift aufgehellt/abgedunkelt, Schrift auf Akzentflächen je nach Helligkeit
 *
 * Enthält qrcode-generator 1.4.4 von Kazuhiko Arase (MIT-Lizenz, https://github.com/kazuhikoarase/qrcode-generator).
 */
(() => {
const VERSION = "16";
const TYPEN = {
  text:     { name: "Text / Überschrift", icon: "mdi:format-title" },
  bild:     { name: "Bild",               icon: "mdi:image-outline" },
  video:    { name: "Video",              icon: "mdi:video-outline" },
  kurztext: { name: "Kurztext",           icon: "mdi:form-textbox" },
  langtext: { name: "Langtext",           icon: "mdi:text-long" },
  auswahl:  { name: "Auswahl",            icon: "mdi:format-list-checks" },
  sterne:   { name: "Sterne (1–5)",       icon: "mdi:star-outline" },
  skala:    { name: "Skala (z. B. 1–10)", icon: "mdi:ray-start-vertex-end" },
  raster:   { name: "Raster",             icon: "mdi:table-large" },
  datum:    { name: "Datum / Uhrzeit",    icon: "mdi:calendar-clock" },
  zahl:     { name: "Zahl",               icon: "mdi:numeric" },
  seite:    { name: "Neue Seite",         icon: "mdi:book-open-page-variant-outline" },
};
const FRAGE_TYPEN = ["kurztext", "langtext", "auswahl", "sterne", "skala", "raster", "datum", "zahl"];
const DATUM_ARTEN = { datum: "Datum", zeit: "Uhrzeit", datumzeit: "Datum und Uhrzeit" };

/* ---- Sprache (Survey Builder): Deutsch ist der Quelltext, andere Sprachen kommen aus i18n/<lang>.json ----
   Schlüssel = deutscher Text; "re:<regulärer Ausdruck>" für Texte mit eingesetzten Werten. Die Oberfläche wird
   im DOM übersetzt (MutationObserver), Texte für PDF/Excel/Zwischenablage über T(). */
const I18N = { lang: "de", dict: null, muster: [], laden: null, warten: [] };
const I18N_BASIS = (() => { try { return new URL(".", import.meta.url).href; } catch (e) { return "/survey_builder_static/"; } })();
const I18N_QUERY = (() => { try { return new URL(import.meta.url).search; } catch (e) { return ""; } })();
function sprachCode(hass) { return String((hass && ((hass.locale && hass.locale.language) || hass.language)) || "de").split("-")[0]; }
function LOC() { return I18N.lang === "de" ? "de-DE" : I18N.lang === "en" ? "en-GB" : I18N.lang; }
function i18nLaden(lang) {
  if (lang === I18N.lang && (I18N.dict || lang === "de")) return Promise.resolve();
  if (I18N.laden && I18N.laden.lang === lang) return I18N.laden.p;
  const holen = (c) => fetch(I18N_BASIS + "i18n/" + c + ".json" + I18N_QUERY).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const p = (lang === "de" ? Promise.resolve(null) : holen(lang).then((d) => d || (lang !== "en" ? holen("en") : null))).then((d) => {
    I18N.lang = d ? lang : "de";
    I18N.dict = {}; I18N.muster = [];
    for (const [k, w] of Object.entries(d || {})) {
      if (k.startsWith("re:")) { try { I18N.muster.push([new RegExp(k.slice(3)), w]); } catch (e) { /* ungültiges Muster */ } }
      else I18N.dict[k] = w;
    }
    if (!d) I18N.dict = null;
    I18N.warten.splice(0).forEach((f) => f());
  });
  I18N.laden = { lang, p };
  return p;
}
function T(s) {
  if (!I18N.dict || typeof s !== "string" || !s) return s;
  if (Object.prototype.hasOwnProperty.call(I18N.dict, s)) return I18N.dict[s];
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if (m[2] !== s && Object.prototype.hasOwnProperty.call(I18N.dict, m[2])) return m[1] + I18N.dict[m[2]] + m[3];
  for (const [re, w] of I18N.muster) if (re.test(s)) return s.replace(re, w);
  return s;
}
const I18N_ATTR = ["placeholder", "title", "aria-label", "label"];
function i18nKnoten(n) {
  if (!I18N.dict) return;
  if (n.nodeType === 3) { const t = T(n.data); if (t !== n.data) n.data = t; return; }
  if (n.nodeType === 11) { for (const k of n.childNodes) i18nKnoten(k); return; }
  if (n.nodeType !== 1) return;
  if (n.tagName === "STYLE" || n.tagName === "SCRIPT") return;
  for (const a of I18N_ATTR) { const w = n.getAttribute && n.getAttribute(a); if (w) { const t = T(w); if (t !== w) n.setAttribute(a, t); } }
  if (n.tagName === "INPUT" && /^(button|submit)$/.test(n.type) && n.value) { const t = T(n.value); if (t !== n.value) n.value = t; }
  if (n.tagName === "TEXTAREA") return;   // Inhalt = Eingabe der Person
  for (const k of n.childNodes) i18nKnoten(k);
  if (n.shadowRoot) i18nKnoten(n.shadowRoot);
}
function i18nBeobachten(wurzel) {
  const beob = new MutationObserver((liste) => {
    if (!I18N.dict) return;
    for (const m of liste) {
      if (m.type === "characterData") { if (!(m.target.parentNode && m.target.parentNode.tagName === "TEXTAREA")) i18nKnoten(m.target); }
      else if (m.type === "attributes") attrUebersetzen(m.target, m.attributeName);
      else if (!(m.target && m.target.tagName === "TEXTAREA")) m.addedNodes.forEach(i18nKnoten);
    }
  });
  beob.observe(wurzel, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: I18N_ATTR });
  return beob;
}
function attrUebersetzen(el, a) { const w = el.getAttribute(a); if (w) { const t = T(w); if (t !== w) el.setAttribute(a, t); } }
const VIDEO_KONVERTER = "https://cloudconvert.com/mov-to-mp4";

/* QR-Code (qrcode-generator, MIT) – eingebettet, damit nichts von außen nachgeladen werden muss */
const qrcode = (function () { var qrcode=function(){var t=function(t,r){var e=t,n=g[r],o=null,i=0,a=null,u=[],f={},c=function(t,r){o=function(t){for(var r=new Array(t),e=0;e<t;e+=1){r[e]=new Array(t);for(var n=0;n<t;n+=1)r[e][n]=null}return r}(i=4*e+17),l(0,0),l(i-7,0),l(0,i-7),s(),h(),d(t,r),e>=7&&v(t),null==a&&(a=p(e,n,u)),w(a,r)},l=function(t,r){for(var e=-1;e<=7;e+=1)if(!(t+e<=-1||i<=t+e))for(var n=-1;n<=7;n+=1)r+n<=-1||i<=r+n||(o[t+e][r+n]=0<=e&&e<=6&&(0==n||6==n)||0<=n&&n<=6&&(0==e||6==e)||2<=e&&e<=4&&2<=n&&n<=4)},h=function(){for(var t=8;t<i-8;t+=1)null==o[t][6]&&(o[t][6]=t%2==0);for(var r=8;r<i-8;r+=1)null==o[6][r]&&(o[6][r]=r%2==0)},s=function(){for(var t=B.getPatternPosition(e),r=0;r<t.length;r+=1)for(var n=0;n<t.length;n+=1){var i=t[r],a=t[n];if(null==o[i][a])for(var u=-2;u<=2;u+=1)for(var f=-2;f<=2;f+=1)o[i+u][a+f]=-2==u||2==u||-2==f||2==f||0==u&&0==f}},v=function(t){for(var r=B.getBCHTypeNumber(e),n=0;n<18;n+=1){var a=!t&&1==(r>>n&1);o[Math.floor(n/3)][n%3+i-8-3]=a}for(n=0;n<18;n+=1){a=!t&&1==(r>>n&1);o[n%3+i-8-3][Math.floor(n/3)]=a}},d=function(t,r){for(var e=n<<3|r,a=B.getBCHTypeInfo(e),u=0;u<15;u+=1){var f=!t&&1==(a>>u&1);u<6?o[u][8]=f:u<8?o[u+1][8]=f:o[i-15+u][8]=f}for(u=0;u<15;u+=1){f=!t&&1==(a>>u&1);u<8?o[8][i-u-1]=f:u<9?o[8][15-u-1+1]=f:o[8][15-u-1]=f}o[i-8][8]=!t},w=function(t,r){for(var e=-1,n=i-1,a=7,u=0,f=B.getMaskFunction(r),c=i-1;c>0;c-=2)for(6==c&&(c-=1);;){for(var g=0;g<2;g+=1)if(null==o[n][c-g]){var l=!1;u<t.length&&(l=1==(t[u]>>>a&1)),f(n,c-g)&&(l=!l),o[n][c-g]=l,-1==(a-=1)&&(u+=1,a=7)}if((n+=e)<0||i<=n){n-=e,e=-e;break}}},p=function(t,r,e){for(var n=A.getRSBlocks(t,r),o=b(),i=0;i<e.length;i+=1){var a=e[i];o.put(a.getMode(),4),o.put(a.getLength(),B.getLengthInBits(a.getMode(),t)),a.write(o)}var u=0;for(i=0;i<n.length;i+=1)u+=n[i].dataCount;if(o.getLengthInBits()>8*u)throw"code length overflow. ("+o.getLengthInBits()+">"+8*u+")";for(o.getLengthInBits()+4<=8*u&&o.put(0,4);o.getLengthInBits()%8!=0;)o.putBit(!1);for(;!(o.getLengthInBits()>=8*u||(o.put(236,8),o.getLengthInBits()>=8*u));)o.put(17,8);return function(t,r){for(var e=0,n=0,o=0,i=new Array(r.length),a=new Array(r.length),u=0;u<r.length;u+=1){var f=r[u].dataCount,c=r[u].totalCount-f;n=Math.max(n,f),o=Math.max(o,c),i[u]=new Array(f);for(var g=0;g<i[u].length;g+=1)i[u][g]=255&t.getBuffer()[g+e];e+=f;var l=B.getErrorCorrectPolynomial(c),h=k(i[u],l.getLength()-1).mod(l);for(a[u]=new Array(l.getLength()-1),g=0;g<a[u].length;g+=1){var s=g+h.getLength()-a[u].length;a[u][g]=s>=0?h.getAt(s):0}}var v=0;for(g=0;g<r.length;g+=1)v+=r[g].totalCount;var d=new Array(v),w=0;for(g=0;g<n;g+=1)for(u=0;u<r.length;u+=1)g<i[u].length&&(d[w]=i[u][g],w+=1);for(g=0;g<o;g+=1)for(u=0;u<r.length;u+=1)g<a[u].length&&(d[w]=a[u][g],w+=1);return d}(o,n)};f.addData=function(t,r){var e=null;switch(r=r||"Byte"){case"Numeric":e=M(t);break;case"Alphanumeric":e=x(t);break;case"Byte":e=m(t);break;case"Kanji":e=L(t);break;default:throw"mode:"+r}u.push(e),a=null},f.isDark=function(t,r){if(t<0||i<=t||r<0||i<=r)throw t+","+r;return o[t][r]},f.getModuleCount=function(){return i},f.make=function(){if(e<1){for(var t=1;t<40;t++){for(var r=A.getRSBlocks(t,n),o=b(),i=0;i<u.length;i++){var a=u[i];o.put(a.getMode(),4),o.put(a.getLength(),B.getLengthInBits(a.getMode(),t)),a.write(o)}var g=0;for(i=0;i<r.length;i++)g+=r[i].dataCount;if(o.getLengthInBits()<=8*g)break}e=t}c(!1,function(){for(var t=0,r=0,e=0;e<8;e+=1){c(!0,e);var n=B.getLostPoint(f);(0==e||t>n)&&(t=n,r=e)}return r}())},f.createTableTag=function(t,r){t=t||2;var e="";e+='<table style="',e+=" border-width: 0px; border-style: none;",e+=" border-collapse: collapse;",e+=" padding: 0px; margin: "+(r=void 0===r?4*t:r)+"px;",e+='">',e+="<tbody>";for(var n=0;n<f.getModuleCount();n+=1){e+="<tr>";for(var o=0;o<f.getModuleCount();o+=1)e+='<td style="',e+=" border-width: 0px; border-style: none;",e+=" border-collapse: collapse;",e+=" padding: 0px; margin: 0px;",e+=" width: "+t+"px;",e+=" height: "+t+"px;",e+=" background-color: ",e+=f.isDark(n,o)?"#000000":"#ffffff",e+=";",e+='"/>';e+="</tr>"}return e+="</tbody>",e+="</table>"},f.createSvgTag=function(t,r,e,n){var o={};"object"==typeof arguments[0]&&(t=(o=arguments[0]).cellSize,r=o.margin,e=o.alt,n=o.title),t=t||2,r=void 0===r?4*t:r,(e="string"==typeof e?{text:e}:e||{}).text=e.text||null,e.id=e.text?e.id||"qrcode-description":null,(n="string"==typeof n?{text:n}:n||{}).text=n.text||null,n.id=n.text?n.id||"qrcode-title":null;var i,a,u,c,g=f.getModuleCount()*t+2*r,l="";for(c="l"+t+",0 0,"+t+" -"+t+",0 0,-"+t+"z ",l+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',l+=o.scalable?"":' width="'+g+'px" height="'+g+'px"',l+=' viewBox="0 0 '+g+" "+g+'" ',l+=' preserveAspectRatio="xMinYMin meet"',l+=n.text||e.text?' role="img" aria-labelledby="'+y([n.id,e.id].join(" ").trim())+'"':"",l+=">",l+=n.text?'<title id="'+y(n.id)+'">'+y(n.text)+"</title>":"",l+=e.text?'<description id="'+y(e.id)+'">'+y(e.text)+"</description>":"",l+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',l+='<path d="',a=0;a<f.getModuleCount();a+=1)for(u=a*t+r,i=0;i<f.getModuleCount();i+=1)f.isDark(a,i)&&(l+="M"+(i*t+r)+","+u+c);return l+='" stroke="transparent" fill="black"/>',l+="</svg>"},f.createDataURL=function(t,r){t=t||2,r=void 0===r?4*t:r;var e=f.getModuleCount()*t+2*r,n=r,o=e-r;return I(e,e,function(r,e){if(n<=r&&r<o&&n<=e&&e<o){var i=Math.floor((r-n)/t),a=Math.floor((e-n)/t);return f.isDark(a,i)?0:1}return 1})},f.createImgTag=function(t,r,e){t=t||2,r=void 0===r?4*t:r;var n=f.getModuleCount()*t+2*r,o="";return o+="<img",o+=' src="',o+=f.createDataURL(t,r),o+='"',o+=' width="',o+=n,o+='"',o+=' height="',o+=n,o+='"',e&&(o+=' alt="',o+=y(e),o+='"'),o+="/>"};var y=function(t){for(var r="",e=0;e<t.length;e+=1){var n=t.charAt(e);switch(n){case"<":r+="&lt;";break;case">":r+="&gt;";break;case"&":r+="&amp;";break;case'"':r+="&quot;";break;default:r+=n}}return r};return f.createASCII=function(t,r){if((t=t||1)<2)return function(t){t=void 0===t?2:t;var r,e,n,o,i,a=1*f.getModuleCount()+2*t,u=t,c=a-t,g={"██":"█","█ ":"▀"," █":"▄","  ":" "},l={"██":"▀","█ ":"▀"," █":" ","  ":" "},h="";for(r=0;r<a;r+=2){for(n=Math.floor((r-u)/1),o=Math.floor((r+1-u)/1),e=0;e<a;e+=1)i="█",u<=e&&e<c&&u<=r&&r<c&&f.isDark(n,Math.floor((e-u)/1))&&(i=" "),u<=e&&e<c&&u<=r+1&&r+1<c&&f.isDark(o,Math.floor((e-u)/1))?i+=" ":i+="█",h+=t<1&&r+1>=c?l[i]:g[i];h+="\n"}return a%2&&t>0?h.substring(0,h.length-a-1)+Array(a+1).join("▀"):h.substring(0,h.length-1)}(r);t-=1,r=void 0===r?2*t:r;var e,n,o,i,a=f.getModuleCount()*t+2*r,u=r,c=a-r,g=Array(t+1).join("██"),l=Array(t+1).join("  "),h="",s="";for(e=0;e<a;e+=1){for(o=Math.floor((e-u)/t),s="",n=0;n<a;n+=1)i=1,u<=n&&n<c&&u<=e&&e<c&&f.isDark(o,Math.floor((n-u)/t))&&(i=0),s+=i?g:l;for(o=0;o<t;o+=1)h+=s+"\n"}return h.substring(0,h.length-1)},f.renderTo2dContext=function(t,r){r=r||2;for(var e=f.getModuleCount(),n=0;n<e;n++)for(var o=0;o<e;o++)t.fillStyle=f.isDark(n,o)?"black":"white",t.fillRect(n*r,o*r,r,r)},f};t.stringToBytes=(t.stringToBytesFuncs={default:function(t){for(var r=[],e=0;e<t.length;e+=1){var n=t.charCodeAt(e);r.push(255&n)}return r}}).default,t.createStringToBytes=function(t,r){var e=function(){for(var e=S(t),n=function(){var t=e.read();if(-1==t)throw"eof";return t},o=0,i={};;){var a=e.read();if(-1==a)break;var u=n(),f=n()<<8|n();i[String.fromCharCode(a<<8|u)]=f,o+=1}if(o!=r)throw o+" != "+r;return i}(),n="?".charCodeAt(0);return function(t){for(var r=[],o=0;o<t.length;o+=1){var i=t.charCodeAt(o);if(i<128)r.push(i);else{var a=e[t.charAt(o)];"number"==typeof a?(255&a)==a?r.push(a):(r.push(a>>>8),r.push(255&a)):r.push(n)}}return r}};var r,e,n,o,i,a=1,u=2,f=4,c=8,g={L:1,M:0,Q:3,H:2},l=0,h=1,s=2,v=3,d=4,w=5,p=6,y=7,B=(r=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],e=1335,n=7973,i=function(t){for(var r=0;0!=t;)r+=1,t>>>=1;return r},(o={}).getBCHTypeInfo=function(t){for(var r=t<<10;i(r)-i(e)>=0;)r^=e<<i(r)-i(e);return 21522^(t<<10|r)},o.getBCHTypeNumber=function(t){for(var r=t<<12;i(r)-i(n)>=0;)r^=n<<i(r)-i(n);return t<<12|r},o.getPatternPosition=function(t){return r[t-1]},o.getMaskFunction=function(t){switch(t){case l:return function(t,r){return(t+r)%2==0};case h:return function(t,r){return t%2==0};case s:return function(t,r){return r%3==0};case v:return function(t,r){return(t+r)%3==0};case d:return function(t,r){return(Math.floor(t/2)+Math.floor(r/3))%2==0};case w:return function(t,r){return t*r%2+t*r%3==0};case p:return function(t,r){return(t*r%2+t*r%3)%2==0};case y:return function(t,r){return(t*r%3+(t+r)%2)%2==0};default:throw"bad maskPattern:"+t}},o.getErrorCorrectPolynomial=function(t){for(var r=k([1],0),e=0;e<t;e+=1)r=r.multiply(k([1,C.gexp(e)],0));return r},o.getLengthInBits=function(t,r){if(1<=r&&r<10)switch(t){case a:return 10;case u:return 9;case f:case c:return 8;default:throw"mode:"+t}else if(r<27)switch(t){case a:return 12;case u:return 11;case f:return 16;case c:return 10;default:throw"mode:"+t}else{if(!(r<41))throw"type:"+r;switch(t){case a:return 14;case u:return 13;case f:return 16;case c:return 12;default:throw"mode:"+t}}},o.getLostPoint=function(t){for(var r=t.getModuleCount(),e=0,n=0;n<r;n+=1)for(var o=0;o<r;o+=1){for(var i=0,a=t.isDark(n,o),u=-1;u<=1;u+=1)if(!(n+u<0||r<=n+u))for(var f=-1;f<=1;f+=1)o+f<0||r<=o+f||0==u&&0==f||a==t.isDark(n+u,o+f)&&(i+=1);i>5&&(e+=3+i-5)}for(n=0;n<r-1;n+=1)for(o=0;o<r-1;o+=1){var c=0;t.isDark(n,o)&&(c+=1),t.isDark(n+1,o)&&(c+=1),t.isDark(n,o+1)&&(c+=1),t.isDark(n+1,o+1)&&(c+=1),0!=c&&4!=c||(e+=3)}for(n=0;n<r;n+=1)for(o=0;o<r-6;o+=1)t.isDark(n,o)&&!t.isDark(n,o+1)&&t.isDark(n,o+2)&&t.isDark(n,o+3)&&t.isDark(n,o+4)&&!t.isDark(n,o+5)&&t.isDark(n,o+6)&&(e+=40);for(o=0;o<r;o+=1)for(n=0;n<r-6;n+=1)t.isDark(n,o)&&!t.isDark(n+1,o)&&t.isDark(n+2,o)&&t.isDark(n+3,o)&&t.isDark(n+4,o)&&!t.isDark(n+5,o)&&t.isDark(n+6,o)&&(e+=40);var g=0;for(o=0;o<r;o+=1)for(n=0;n<r;n+=1)t.isDark(n,o)&&(g+=1);return e+=Math.abs(100*g/r/r-50)/5*10},o),C=function(){for(var t=new Array(256),r=new Array(256),e=0;e<8;e+=1)t[e]=1<<e;for(e=8;e<256;e+=1)t[e]=t[e-4]^t[e-5]^t[e-6]^t[e-8];for(e=0;e<255;e+=1)r[t[e]]=e;var n={glog:function(t){if(t<1)throw"glog("+t+")";return r[t]},gexp:function(r){for(;r<0;)r+=255;for(;r>=256;)r-=255;return t[r]}};return n}();function k(t,r){if(void 0===t.length)throw t.length+"/"+r;var e=function(){for(var e=0;e<t.length&&0==t[e];)e+=1;for(var n=new Array(t.length-e+r),o=0;o<t.length-e;o+=1)n[o]=t[o+e];return n}(),n={getAt:function(t){return e[t]},getLength:function(){return e.length},multiply:function(t){for(var r=new Array(n.getLength()+t.getLength()-1),e=0;e<n.getLength();e+=1)for(var o=0;o<t.getLength();o+=1)r[e+o]^=C.gexp(C.glog(n.getAt(e))+C.glog(t.getAt(o)));return k(r,0)},mod:function(t){if(n.getLength()-t.getLength()<0)return n;for(var r=C.glog(n.getAt(0))-C.glog(t.getAt(0)),e=new Array(n.getLength()),o=0;o<n.getLength();o+=1)e[o]=n.getAt(o);for(o=0;o<t.getLength();o+=1)e[o]^=C.gexp(C.glog(t.getAt(o))+r);return k(e,0).mod(t)}};return n}var A=function(){var t=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],r=function(t,r){var e={};return e.totalCount=t,e.dataCount=r,e},e={};return e.getRSBlocks=function(e,n){var o=function(r,e){switch(e){case g.L:return t[4*(r-1)+0];case g.M:return t[4*(r-1)+1];case g.Q:return t[4*(r-1)+2];case g.H:return t[4*(r-1)+3];default:return}}(e,n);if(void 0===o)throw"bad rs block @ typeNumber:"+e+"/errorCorrectionLevel:"+n;for(var i=o.length/3,a=[],u=0;u<i;u+=1)for(var f=o[3*u+0],c=o[3*u+1],l=o[3*u+2],h=0;h<f;h+=1)a.push(r(c,l));return a},e}(),b=function(){var t=[],r=0,e={getBuffer:function(){return t},getAt:function(r){var e=Math.floor(r/8);return 1==(t[e]>>>7-r%8&1)},put:function(t,r){for(var n=0;n<r;n+=1)e.putBit(1==(t>>>r-n-1&1))},getLengthInBits:function(){return r},putBit:function(e){var n=Math.floor(r/8);t.length<=n&&t.push(0),e&&(t[n]|=128>>>r%8),r+=1}};return e},M=function(t){var r=a,e=t,n={getMode:function(){return r},getLength:function(t){return e.length},write:function(t){for(var r=e,n=0;n+2<r.length;)t.put(o(r.substring(n,n+3)),10),n+=3;n<r.length&&(r.length-n==1?t.put(o(r.substring(n,n+1)),4):r.length-n==2&&t.put(o(r.substring(n,n+2)),7))}},o=function(t){for(var r=0,e=0;e<t.length;e+=1)r=10*r+i(t.charAt(e));return r},i=function(t){if("0"<=t&&t<="9")return t.charCodeAt(0)-"0".charCodeAt(0);throw"illegal char :"+t};return n},x=function(t){var r=u,e=t,n={getMode:function(){return r},getLength:function(t){return e.length},write:function(t){for(var r=e,n=0;n+1<r.length;)t.put(45*o(r.charAt(n))+o(r.charAt(n+1)),11),n+=2;n<r.length&&t.put(o(r.charAt(n)),6)}},o=function(t){if("0"<=t&&t<="9")return t.charCodeAt(0)-"0".charCodeAt(0);if("A"<=t&&t<="Z")return t.charCodeAt(0)-"A".charCodeAt(0)+10;switch(t){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+t}};return n},m=function(r){var e=f,n=t.stringToBytes(r),o={getMode:function(){return e},getLength:function(t){return n.length},write:function(t){for(var r=0;r<n.length;r+=1)t.put(n[r],8)}};return o},L=function(r){var e=c,n=t.stringToBytesFuncs.SJIS;if(!n)throw"sjis not supported.";!function(){var t=n("友");if(2!=t.length||38726!=(t[0]<<8|t[1]))throw"sjis not supported."}();var o=n(r),i={getMode:function(){return e},getLength:function(t){return~~(o.length/2)},write:function(t){for(var r=o,e=0;e+1<r.length;){var n=(255&r[e])<<8|255&r[e+1];if(33088<=n&&n<=40956)n-=33088;else{if(!(57408<=n&&n<=60351))throw"illegal char at "+(e+1)+"/"+n;n-=49472}n=192*(n>>>8&255)+(255&n),t.put(n,13),e+=2}if(e<r.length)throw"illegal char at "+(e+1)}};return i},D=function(){var t=[],r={writeByte:function(r){t.push(255&r)},writeShort:function(t){r.writeByte(t),r.writeByte(t>>>8)},writeBytes:function(t,e,n){e=e||0,n=n||t.length;for(var o=0;o<n;o+=1)r.writeByte(t[o+e])},writeString:function(t){for(var e=0;e<t.length;e+=1)r.writeByte(t.charCodeAt(e))},toByteArray:function(){return t},toString:function(){var r="";r+="[";for(var e=0;e<t.length;e+=1)e>0&&(r+=","),r+=t[e];return r+="]"}};return r},S=function(t){var r=t,e=0,n=0,o=0,i={read:function(){for(;o<8;){if(e>=r.length){if(0==o)return-1;throw"unexpected end of file./"+o}var t=r.charAt(e);if(e+=1,"="==t)return o=0,-1;t.match(/^\s$/)||(n=n<<6|a(t.charCodeAt(0)),o+=6)}var i=n>>>o-8&255;return o-=8,i}},a=function(t){if(65<=t&&t<=90)return t-65;if(97<=t&&t<=122)return t-97+26;if(48<=t&&t<=57)return t-48+52;if(43==t)return 62;if(47==t)return 63;throw"c:"+t};return i},I=function(t,r,e){for(var n=function(t,r){var e=t,n=r,o=new Array(t*r),i={setPixel:function(t,r,n){o[r*e+t]=n},write:function(t){t.writeString("GIF87a"),t.writeShort(e),t.writeShort(n),t.writeByte(128),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(255),t.writeByte(255),t.writeByte(255),t.writeString(","),t.writeShort(0),t.writeShort(0),t.writeShort(e),t.writeShort(n),t.writeByte(0);var r=a(2);t.writeByte(2);for(var o=0;r.length-o>255;)t.writeByte(255),t.writeBytes(r,o,255),o+=255;t.writeByte(r.length-o),t.writeBytes(r,o,r.length-o),t.writeByte(0),t.writeString(";")}},a=function(t){for(var r=1<<t,e=1+(1<<t),n=t+1,i=u(),a=0;a<r;a+=1)i.add(String.fromCharCode(a));i.add(String.fromCharCode(r)),i.add(String.fromCharCode(e));var f,c,g,l=D(),h=(f=l,c=0,g=0,{write:function(t,r){if(t>>>r!=0)throw"length over";for(;c+r>=8;)f.writeByte(255&(t<<c|g)),r-=8-c,t>>>=8-c,g=0,c=0;g|=t<<c,c+=r},flush:function(){c>0&&f.writeByte(g)}});h.write(r,n);var s=0,v=String.fromCharCode(o[s]);for(s+=1;s<o.length;){var d=String.fromCharCode(o[s]);s+=1,i.contains(v+d)?v+=d:(h.write(i.indexOf(v),n),i.size()<4095&&(i.size()==1<<n&&(n+=1),i.add(v+d)),v=d)}return h.write(i.indexOf(v),n),h.write(e,n),h.flush(),l.toByteArray()},u=function(){var t={},r=0,e={add:function(n){if(e.contains(n))throw"dup key:"+n;t[n]=r,r+=1},size:function(){return r},indexOf:function(r){return t[r]},contains:function(r){return void 0!==t[r]}};return e};return i}(t,r),o=0;o<r;o+=1)for(var i=0;i<t;i+=1)n.setPixel(i,o,e(i,o));var a=D();n.write(a);for(var u=function(){var t=0,r=0,e=0,n="",o={},i=function(t){n+=String.fromCharCode(a(63&t))},a=function(t){if(t<0);else{if(t<26)return 65+t;if(t<52)return t-26+97;if(t<62)return t-52+48;if(62==t)return 43;if(63==t)return 47}throw"n:"+t};return o.writeByte=function(n){for(t=t<<8|255&n,r+=8,e+=1;r>=6;)i(t>>>r-6),r-=6},o.flush=function(){if(r>0&&(i(t<<6-r),t=0,r=0),e%3!=0)for(var o=3-e%3,a=0;a<o;a+=1)n+="="},o.toString=function(){return n},o}(),f=a.toByteArray(),c=0;c<f.length;c+=1)u.writeByte(f[c]);return u.flush(),"data:image/gif;base64,"+u};return t}();qrcode.stringToBytesFuncs["UTF-8"]=function(t){return function(t){for(var r=[],e=0;e<t.length;e++){var n=t.charCodeAt(e);n<128?r.push(n):n<2048?r.push(192|n>>6,128|63&n):n<55296||n>=57344?r.push(224|n>>12,128|n>>6&63,128|63&n):(e++,n=65536+((1023&n)<<10|1023&t.charCodeAt(e)),r.push(240|n>>18,128|n>>12&63,128|n>>6&63,128|63&n))}return r}(t)}; return qrcode; })();
function qrSvg(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
}
/* Symbol im Browser-Tab: Zeichnen auf Canvas (Standard-Klemmbrett wie auf dem Server, Emoji) */
const SYMBOL_EMOJIS = ["🎳", "🎺", "🎷", "🥁", "🎵", "🎉", "📋", "🗓️", "⛺", "🚌", "🍕", "🎄"];
const EMOJI_SCHRIFT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
// Weiß oder Dunkel auf der Farbe? (Kontrast zu Weiß nach WCAG mindestens 2:1, wie auf dem Server)
function aufFarbe(farbe) {
  const k = (i) => { const c = parseInt(String(farbe).slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * k(1) + 0.7152 * k(3) + 0.0722 * k(5);
  return 1.05 / (L + 0.05) >= 2 ? "#fff" : "#141414";
}
function symbolZeichnen(c, { art, farbe, emoji, flaeche }) {
  const g = c.getContext("2d"), G = 180, f = c.width / G;
  g.setTransform(f, 0, 0, f, 0, 0); g.clearRect(0, 0, G, G);
  const rund = (x0, y0, x1, y1, r, col) => { g.fillStyle = col; g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0, r); g.fill(); };
  if (art === "emoji" && emoji) {
    if (flaeche) rund(0, 0, G, G, 40, farbe);
    const groesse = flaeche ? 116 : 160;
    g.font = groesse + "px " + EMOJI_SCHRIFT; g.textAlign = "left"; g.textBaseline = "alphabetic";
    const m = g.measureText(emoji);
    const L = m.actualBoundingBoxLeft || 0, R = m.actualBoundingBoxRight || m.width, A = m.actualBoundingBoxAscent || groesse * 0.8, D = m.actualBoundingBoxDescent || 0;
    g.fillStyle = "#000";
    g.fillText(emoji, G / 2 - (R - L) / 2, G / 2 + (A - D) / 2);
    return;
  }
  rund(0, 0, G, G, 40, farbe);
  const vorne = aufFarbe(farbe);
  rund(44, 40, 136, 156, 13, vorne);
  rund(63, 23, 117, 61, 11, farbe);
  rund(70, 30, 110, 54, 7, vorne);
  g.strokeStyle = farbe; g.lineWidth = 14; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(64, 100); g.lineTo(83, 119); g.lineTo(117, 83); g.stroke();
}
function canvasPng(c) { return new Promise((ok, nein) => c.toBlob((b) => (b ? ok(b) : nein(new Error("Bild konnte nicht erzeugt werden"))), "image/png")); }

// erste Farbe = Home-Assistant-Blau (Standard), danach weitere Akzentfarben
const FARBEN = ["#009AC7", "#0288D1", "#43A047", "#DB4437", "#FF9800", "#8E24AA", "#00897B", "#5E5E5E"];
const STANDARD_DANKE = "Vielen Dank! Deine Antwort wurde gespeichert.";
const STANDARD_DATENSCHUTZ = "Deine Angaben werden nur für die Organisation dieser Umfrage verwendet. Sie werden auf einem privaten Server gespeichert, nicht an Dritte weitergegeben und nach Abschluss der Umfrage gelöscht.";
const STATUS = { entwurf: "Entwurf", aktiv: "Aktiv", geschlossen: "Geschlossen" };

const neueId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function h(tag, attrs, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "style" && typeof v === "object") for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith("--")) e.style.setProperty(sk, sv); else e.style[sk] = sv; }
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else if (k === "html") e.innerHTML = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const icon = (name) => h("ha-icon", { icon: name });
/* replaceChildren ohne leere Einträge (null/false würden sonst als Text erscheinen) */
const setze = (el, ...kinder) => el.replaceChildren(...kinder.flat().filter((k) => k != null && k !== false));

const anzahlText = (n) => `${n} ${n === 1 ? "Antwort" : "Antworten"}`;

function datum(iso, mitZeit = true) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString(LOC(), { day: "2-digit", month: "2-digit", year: "numeric" }) +
    (mitZeit ? ", " + d.toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit" }) : "");
}

/* ------------------------------------------------------------------ */
/* Minimaler XLSX-Schreiber (ZIP ohne Kompression, Inline-Strings)      */
/* ------------------------------------------------------------------ */
const CRC_TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(dateien) {
  const enc = new TextEncoder(), teile = [], zentral = []; let off = 0;
  for (const [name, inhalt] of dateien) {
    const n = enc.encode(name), d = enc.encode(inhalt), crc = crc32(d);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true); lh.setUint16(26, n.length, true); lh.setUint16(28, 0, true);
    teile.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true); ch.setUint16(28, n.length, true);
    ch.setUint32(42, off, true);
    zentral.push(new Uint8Array(ch.buffer), n);
    off += 30 + n.length + d.length;
  }
  const zgr = zentral.reduce((s, x) => s + x.length, 0);
  const ende = new DataView(new ArrayBuffer(22));
  ende.setUint32(0, 0x06054b50, true); ende.setUint16(8, dateien.length, true); ende.setUint16(10, dateien.length, true);
  ende.setUint32(12, zgr, true); ende.setUint32(16, off, true);
  return new Blob([...teile, ...zentral, new Uint8Array(ende.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function spalte(i) { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
/* zeilen: Array von Arrays; Zelle = string | number | {d: serial} | {s, wert} ; breiten: Array */
function blattXml(zeilen, breiten, kopfzeile = true, filter = true) {
  const r = [];
  zeilen.forEach((z, ri) => {
    const zellen = z.map((v, ci) => {
      const ref = spalte(ci) + (ri + 1);
      let stil = ri === 0 && kopfzeile ? 1 : 0;
      if (v == null || v === "") return stil ? `<c r="${ref}" s="${stil}"/>` : "";
      if (typeof v === "object" && "d" in v) return `<c r="${ref}" s="${v.stil || 2}"><v>${v.d}</v></c>`;
      if (typeof v === "object" && "p" in v) return `<c r="${ref}" s="4"><v>${v.p}</v></c>`;
      if (typeof v === "number") return `<c r="${ref}"${stil ? ` s="${stil}"` : ""}><v>${v}</v></c>`;
      if (!stil && String(v).length > 60) stil = 3;
      return `<c r="${ref}" t="inlineStr"${stil ? ` s="${stil}"` : ""}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }).join("");
    r.push(`<row r="${ri + 1}">${zellen}</row>`);
  });
  const cols = breiten.map((b, i) => `<col min="${i + 1}" max="${i + 1}" width="${b}" customWidth="1"/>`).join("");
  const letzte = spalte(Math.max(0, (zeilen[0] || []).length - 1)) + Math.max(1, zeilen.length);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    (kopfzeile ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`) +
    `<sheetFormatPr defaultRowHeight="15"/>` + (cols ? `<cols>${cols}</cols>` : "") +
    `<sheetData>${r.join("")}</sheetData>` + (kopfzeile && filter && zeilen.length > 1 ? `<autoFilter ref="A1:${letzte}"/>` : "") + `</worksheet>`;
}
function xlsx(blaetter) {
  const ws = blaetter.map((b, i) => `<sheet name="${xml(b.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  const rels = blaetter.map((b, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
  const dateien = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      blaetter.map((b, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") + `</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${ws}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${blaetter.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd.mm.yyyy hh:mm"/><numFmt numFmtId="165" formatCode="dd.mm.yyyy"/><numFmt numFmtId="166" formatCode="hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF009AC7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ];
  blaetter.forEach((b, i) => dateien.push([`xl/worksheets/sheet${i + 1}.xml`, blattXml(b.zeilen, b.breiten, b.kopf !== false, b.filter !== false)]));
  return zip(dateien);
}
/* ISO mit Offset -> Excel-Seriennummer in der Ortszeit des Eingangs */
function excelDatum(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):?(\d\d)?/.exec(iso || "");
  if (!m) return iso || "";
  return { d: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 864e5 + 25569 };
}

/* ------------------------------------------------------------------ */
/* Auswertung: Spalten und Zählungen aus Definition + Archiv           */
/* ------------------------------------------------------------------ */
function fragenSpalten(def, archiv, antworten) {
  const spalten = [];
  const bekannt = new Set();
  const karteMit = (liste, alt) => {
    const m = {};
    for (const o of liste || []) m[o.id] = o.text;
    for (const [id, t] of Object.entries(alt || {})) if (!(id in m)) m[id] = t + " (entfernt)";
    return m;
  };
  for (const k of def.karten || []) {
    if (!FRAGE_TYPEN.includes(k.typ)) continue;
    bekannt.add(k.id);
    const alt = (archiv || {})[k.id] || {};
    spalten.push({ id: k.id, typ: k.typ, titel: k.titel || TYPEN[k.typ].name, karte: k, entfernt: false,
      optionen: karteMit(k.optionen, alt.optionen), zeilen: karteMit(k.zeilen, alt.zeilen), spaltenText: karteMit(k.spalten, alt.spalten) });
  }
  const genutzt = new Set();
  for (const a of antworten) for (const id of Object.keys(a.a || {})) genutzt.add(id);
  for (const id of genutzt) {
    if (bekannt.has(id)) continue;
    const alt = (archiv || {})[id] || {};
    spalten.push({ id, typ: alt.typ || "kurztext", titel: (alt.titel || T("Frage ") + id) + " " + T("(entfernt)"), karte: null, entfernt: true,
      optionen: alt.optionen || {}, zeilen: alt.zeilen || {}, spaltenText: alt.spalten || {} });
  }
  return spalten;
}
function datumAnzeige(w, art) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?$/.exec(w || "");
  if (art === "zeit" || /^\d\d:\d\d$/.test(w || "")) return w + T(" Uhr");
  if (!m) return w;
  return `${m[3]}.${m[2]}.${m[1]}` + (m[4] ? ` ${m[4]}${T(" Uhr")}` : "");
}
function zahlAnzeige(w) { return typeof w === "number" ? w.toLocaleString(LOC(), { maximumFractionDigits: 4 }) : String(w); }
function wertText(sp, w) {
  if (w == null) return "";
  if (sp.typ === "auswahl" && typeof w === "object") {
    return (w.o || []).map((o) => (o === "_s" ? T("Sonstiges: ") + (w.s || "") : sp.optionen[o] || "?")).join(", ");
  }
  if (sp.typ === "raster" && typeof w === "object") {
    return Object.entries(w).map(([z, c]) => `${sp.zeilen[z] || "?"}: ${sp.spaltenText[c] || "?"}`).join("; ");
  }
  if (sp.typ === "datum") return datumAnzeige(w, sp.karte && sp.karte.art);
  if (sp.typ === "zahl") return zahlAnzeige(w) + (sp.karte && sp.karte.einheit ? " " + sp.karte.einheit : "");
  return w;
}
/* Excel-Zelle für Datum/Uhrzeit */
function excelDatumWert(w, art) {
  let m;
  if ((m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(w))) return { d: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 864e5 + 25569 };
  if ((m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(w))) return { d: Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 + 25569, stil: 5 };
  if ((m = /^(\d\d):(\d\d)$/.exec(w))) return { d: (+m[1] * 60 + +m[2]) / 1440, stil: 6 };
  return w;
}

/* ================================================================== */
/* ------------------------------------------------------------------ */
/* Export als PDF (A4, echtes Text-PDF) und JPG (ein langes Bild).      */
/* Im Browser erzeugt – ohne Zusatzbibliothek, immer im hellen Design,  */
/* in der Umfragefarbe. Nichts geht an den Server.                      */
/* ------------------------------------------------------------------ */
const EXP = {
  bg: "#FAFAFA", karte: "#FFFFFF", linie: "#E0E0E0", bg2: "#EDEDED", t1: "#141414", t2: "#5E5E5E",
  schrift: 'Roboto,"Noto Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,' + EMOJI_SCHRIFT,
  padX: 22, padT: 18, padB: 14, abstand: 12, r: 12,
  // A4 in CSS-Pixeln (96 dpi): 794 × 1123
  seiteB: 794, seiteH: 1123, rand: 40, randOben: 40, randUnten: 60,
  jpgRand: 32,
};
const expRgb = (f) => { const m = /^#?([0-9a-f]{6})$/i.exec(f || ""); const n = parseInt(m ? m[1] : "009AC7", 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const expMisch = (a, b, anteilA) => { const x = expRgb(a), y = expRgb(b); return "rgb(" + x.map((v, i) => Math.round(v * anteilA + y[i] * (1 - anteilA))).join(",") + ")"; };
const expSchrift = (g, px, gewicht = 400) => { g.font = `${gewicht} ${px}px ${EXP.schrift}`; };
function expRund(g, x, y, b, hh, r) {
  r = Math.min(r, b / 2, hh / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + b, y, x + b, y + hh, r); g.arcTo(x + b, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + b, y, r); g.closePath();
}
/* Text in Zeilen umbrechen (Absätze bleiben, überlange Wörter werden getrennt) */
function expUmbruch(g, text, breite) {
  const zeilen = [];
  for (const absatz of String(text == null ? "" : text).split("\n")) {
    let z = "";
    for (const w of absatz.split(/(\s+)/)) {
      if (!w) continue;
      if (g.measureText(z + w).width <= breite) { z += w; continue; }
      if (/^\s+$/.test(w)) { zeilen.push(z.trimEnd()); z = ""; continue; }
      if (z.trim()) { zeilen.push(z.trimEnd()); z = ""; }
      let rest = Array.from(w);
      while (rest.length && g.measureText(rest.join("")).width > breite) {
        let lo = 1, hi = rest.length;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (g.measureText(rest.slice(0, mid).join("")).width <= breite) lo = mid; else hi = mid - 1; }
        zeilen.push(rest.slice(0, lo).join("")); rest = rest.slice(lo);
      }
      z = rest.join("");
    }
    zeilen.push(z.trimEnd());
  }
  return zeilen;
}
function expZeilen(g, zeilen, x, y, lh, ausr = "left", breite = 0) {
  g.textAlign = ausr; g.textBaseline = "middle";
  const xx = ausr === "center" ? x + breite / 2 : ausr === "right" ? x + breite : x;
  zeilen.forEach((z, i) => g.fillText(z, xx, y + i * lh + lh / 2));
  g.textAlign = "left";
}

/* Inhalte wie in der Ansicht „Auswertung“ (alle Texte ausgeklappt) */
function exportAuswertung(spalten, antworten) {
  return spalten.map((sp) => {
    const werte = antworten.map((a) => (a.a || {})[sp.id]).filter((w) => w != null && w !== "");
    const b = { kopf: { titel: sp.titel, rechts: `${werte.length} ${werte.length === 1 ? T("Antwort") : T("Antworten")}` }, teile: [] };
    const balken = (label, n, gesamt) => b.teile.push({ t: "balken", label, rechts: `${n} · ${gesamt ? Math.round((n / gesamt) * 100) : 0} %`, anteil: gesamt ? n / gesamt : 0 });
    if (sp.typ === "auswahl") {
      const zaehl = {}, sonst = [];
      for (const w of werte) for (const o of w.o || []) { zaehl[o] = (zaehl[o] || 0) + 1; if (o === "_s" && w.s) sonst.push(w.s); }
      const ids = Object.keys(sp.optionen).filter((id) => !sp.optionen[id].endsWith("(entfernt)") || zaehl[id]);
      if (zaehl._s || (sp.karte && sp.karte.sonstiges)) ids.push("_s");
      const maxe = {};
      if (sp.karte && sp.karte.kontingent) for (const o of sp.karte.optionen || []) if (o.max) maxe[o.id] = o.max;
      for (const id of ids) balken((id === "_s" ? T("Sonstiges") : sp.optionen[id]) + (maxe[id] ? T(` (${zaehl[id] || 0} von ${maxe[id]} Plätzen)`) : ""), zaehl[id] || 0, werte.length);
      if (sp.karte && sp.karte.mehrfach) b.teile.push({ t: "hilfe", text: T("Mehrfachauswahl – Anteile bezogen auf alle, die die Frage beantwortet haben.") });
      if (sonst.length) { b.teile.push({ t: "untertitel", text: T(`Sonstiges-Angaben (${sonst.length})`) }); for (const s of sonst) b.teile.push({ t: "box", text: s }); }
    } else if (sp.typ === "sterne" || sp.typ === "skala") {
      const lo = sp.typ === "sterne" ? 1 : (sp.karte ? sp.karte.von : Math.min(...werte));
      const hi = sp.typ === "sterne" ? 5 : (sp.karte ? sp.karte.bis : Math.max(...werte));
      const schnitt = werte.length ? werte.reduce((s, x) => s + x, 0) / werte.length : 0;
      b.teile.push({ t: "schnitt", zahl: werte.length ? schnitt.toFixed(1).replace(".", ",") : "–",
        text: sp.typ === "sterne" ? T("von 5 Sternen") : `Durchschnitt (Skala ${lo}–${hi}${sp.karte && sp.karte.links ? `: ${sp.karte.links} … ${sp.karte.rechts}` : ""})` });
      for (let w = hi; w >= lo; w--) balken(sp.typ === "sterne" ? "★".repeat(w) : String(w), werte.filter((x) => x === w).length, werte.length);
    } else if (sp.typ === "raster") {
      const zeilen = Object.keys(sp.zeilen).filter((z) => !sp.zeilen[z].endsWith("(entfernt)") || werte.some((w) => w[z]));
      const sps = Object.keys(sp.spaltenText).filter((c) => !sp.spaltenText[c].endsWith("(entfernt)") || werte.some((w) => Object.values(w).includes(c)));
      b.teile.push({ t: "raster", kopf: sps.map((c) => sp.spaltenText[c]), zeilen: zeilen.map((z) => {
        const n = sps.map((c) => werte.filter((w) => w[z] === c).length);
        const summe = n.reduce((a, x) => a + x, 0), top = Math.max(...n);
        return { label: sp.zeilen[z], werte: n, anteile: n.map((x) => (summe ? x / summe : 0)), top };
      }) });
    } else if (sp.typ === "zahl") {
      const z = werte.filter((x) => typeof x === "number");
      const summe = z.reduce((a, x) => a + x, 0);
      const ein = sp.karte && sp.karte.einheit ? " " + sp.karte.einheit : "";
      b.teile.push({ t: "kennzahlen", werte: [[T("Summe"), summe], [T("Durchschnitt"), z.length ? summe / z.length : null], [T("Kleinster Wert"), z.length ? Math.min(...z) : null], [T("Größter Wert"), z.length ? Math.max(...z) : null]]
        .map(([n, v]) => [n, v == null ? "–" : zahlAnzeige(Math.round(v * 100) / 100) + ein]) });
    } else if (sp.typ === "datum") {
      const zaehl = {};
      for (const w of werte) zaehl[w] = (zaehl[w] || 0) + 1;
      for (const w of Object.keys(zaehl).sort()) balken(datumAnzeige(w, sp.karte && sp.karte.art), zaehl[w], werte.length);
    } else {
      for (const t of werte) b.teile.push({ t: "box", text: String(t) });
    }
    if (!b.teile.length) b.teile.push({ t: "hilfe", text: T("Keine Antworten auf diese Frage.") });
    return b;
  });
}
/* Inhalte wie in der Ansicht „Einzeln“ (Reihenfolge wie übergeben) */
function exportEinzeln(spalten, antworten, nummer) {
  return antworten.map((a) => {
    const teile = spalten.flatMap((sp) => {
      const w = (a.a || {})[sp.id];
      if (w == null || w === "") return [];
      return [{ t: "paar", dt: sp.titel, dd: sp.typ === "sterne" ? "★".repeat(w) + "☆".repeat(5 - w) : String(wertText(sp, w)) }];
    });
    return { kopf: { titel: `#${nummer.get(a.id) || "?"}`, inline: " · " + datum(a.zeit) }, teile: teile.length ? teile : [{ t: "hilfe", text: T("Keine Angaben.") }] };
  });
}

/* Teile messen → {h, vor, zeichne(g, x, y)}; iw = Innenbreite der Karte */
function exportTeile(g, b, iw, farbe, maxH) {
  const akzText = expMisch(farbe, EXP.t1, 0.78);
  const aus = [];
  // Kopf der Karte
  {
    const k = b.kopf;
    expSchrift(g, 12.5); const rw = k.rechts ? g.measureText(k.rechts).width : 0;
    expSchrift(g, 16, 500);
    const tw = k.inline ? g.measureText(k.titel).width : 0;
    const zeilen = expUmbruch(g, k.titel, iw - (rw ? rw + 10 : 0));
    let inl = null;
    if (k.inline) { expSchrift(g, 12.5); inl = expUmbruch(g, k.inline, iw - tw - 4); }
    const hh = Math.max(zeilen.length * 22, inl ? inl.length * 18 : 0);
    aus.push({ h: hh, vor: 0, zeichne: (g, x, y) => {
      g.fillStyle = EXP.t1; expSchrift(g, 16, 500); expZeilen(g, zeilen, x, y, 22);
      if (inl) { g.fillStyle = EXP.t2; expSchrift(g, 12.5); g.textBaseline = "alphabetic"; inl.forEach((z, i) => g.fillText(z, x + tw, y + 16 + i * 18)); }
      if (k.rechts) { g.fillStyle = EXP.t2; expSchrift(g, 12.5); g.textAlign = "right"; g.textBaseline = "alphabetic"; g.fillText(k.rechts, x + iw, y + 16); g.textAlign = "left"; }
    } });
  }
  // Hinweis, wenn eine Karte auf der nächsten Seite weitergeht
  {
    expSchrift(g, 12.5); let ft = b.kopf.titel + (b.kopf.inline || "");
    while (ft.length > 1 && g.measureText(ft + T(" (Fortsetzung)")).width > iw) ft = ft.slice(0, -2) + "…";
    ft += T(" (Fortsetzung)");
    aus.fort = { h: 18, zeichne: (g, x, y) => { expSchrift(g, 12.5); g.fillStyle = EXP.t2; expZeilen(g, [ft], x, y, 18); } };
  }
  let vorPaar = false, vorTyp = "";
  for (const t of b.teile) {
    if (t.t === "balken") {
      expSchrift(g, 14); const rw = g.measureText(t.rechts).width;
      const zeilen = expUmbruch(g, t.label, iw - rw - 12);
      const lh = 20, hh = zeilen.length * lh + 4 + 10;
      aus.push({ h: hh, vor: 10, zeichne: (g, x, y) => {
        expSchrift(g, 14); g.fillStyle = EXP.t1; expZeilen(g, zeilen, x, y, lh);
        g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(t.rechts, x + iw, y + lh / 2); g.textAlign = "left";
        const sy = y + zeilen.length * lh + 4;
        g.fillStyle = EXP.bg2; expRund(g, x, sy, iw, 10, 5); g.fill();
        if (t.anteil > 0) { g.fillStyle = farbe; expRund(g, x, sy, Math.max(10, iw * t.anteil), 10, 5); g.fill(); }
      } });
    } else if (t.t === "hilfe" || t.t === "untertitel") {
      const px = t.t === "hilfe" ? 12.5 : 14, lh = t.t === "hilfe" ? 18 : 20;
      expSchrift(g, px); const zeilen = expUmbruch(g, t.text, iw);
      aus.push({ h: zeilen.length * lh, vor: 10, zeichne: (g, x, y) => { expSchrift(g, px); g.fillStyle = t.t === "hilfe" ? EXP.t2 : akzText; expZeilen(g, zeilen, x, y, lh); } });
    } else if (t.t === "box") {
      expSchrift(g, 14); const lh = 20;
      const alle = expUmbruch(g, t.text, iw - 24);
      // sehr lange Texte auf mehrere Stücke verteilen (Seitenumbruch)
      const proStueck = Math.max(3, Math.floor((maxH - 120) / lh));
      for (let i = 0; i < alle.length; i += proStueck) {
        const zeilen = alle.slice(i, i + proStueck), erst = i === 0, letzt = i + proStueck >= alle.length;
        aus.push({ h: zeilen.length * lh + (erst ? 8 : 0) + (letzt ? 8 : 0), vor: erst ? (vorTyp === "box" || vorTyp === "untertitel" ? 6 : 10) : 0, zeichne: (g, x, y, hh) => {
          // Fortsetzungen überlappen, damit kein Spalt entsteht
          const y0 = y - (erst ? 0 : 8), y1 = y + hh + (letzt ? 0 : 8);
          g.fillStyle = EXP.bg2; expRund(g, x, y0, iw, y1 - y0, 8); g.fill();
          expSchrift(g, 14); g.fillStyle = EXP.t1; expZeilen(g, zeilen, x + 12, y + (erst ? 8 : 0), lh);
        } });
      }
    } else if (t.t === "schnitt") {
      expSchrift(g, 34, 600); const zw = g.measureText(t.zahl).width;
      expSchrift(g, 12.5); const zeilen = expUmbruch(g, t.text, iw - zw - 10);
      const hh = Math.max(44, zeilen.length * 18 + 22);
      aus.push({ h: hh, vor: 10, zeichne: (g, x, y) => {
        g.textBaseline = "alphabetic"; expSchrift(g, 34, 600); g.fillStyle = akzText; g.fillText(t.zahl, x, y + 36);
        expSchrift(g, 12.5); g.fillStyle = EXP.t2; zeilen.forEach((z, i) => g.fillText(z, x + zw + 10, y + 36 + i * 18));
      } });
    } else if (t.t === "raster") {
      const n = t.kopf.length || 1;
      const lw = Math.max(110, iw * 0.3), cw = (iw - lw) / n;
      expSchrift(g, 12, 600); const kopfZ = t.kopf.map((s) => expUmbruch(g, s, cw - 12));
      const kh = Math.max(1, ...kopfZ.map((z) => z.length)) * 16 + 12;
      aus.push({ h: kh, vor: 10, zeichne: (g, x, y) => {
        expSchrift(g, 12, 600); g.fillStyle = EXP.t2; kopfZ.forEach((z, i) => expZeilen(g, z, x + lw + i * cw, y + 6, 16, "center", cw));
        g.fillStyle = EXP.linie; g.fillRect(x, y + kh - 1, iw, 1);
      } });
      for (const z of t.zeilen) {
        expSchrift(g, 14, 500); const lz = expUmbruch(g, z.label, lw - 16);
        const hh = Math.max(1, lz.length) * 20 + 12;
        aus.push({ h: hh, vor: 0, zeichne: (g, x, y) => {
          z.werte.forEach((v, i) => {
            if (z.anteile[i] > 0) { g.fillStyle = expMisch(farbe, EXP.karte, z.anteile[i] * 0.45); g.fillRect(x + lw + i * cw, y, cw, hh - 1); }
            expSchrift(g, 14, v && v === z.top ? 700 : 400); g.fillStyle = EXP.t1; expZeilen(g, [String(v)], x + lw + i * cw, y + (hh - 20) / 2, 20, "center", cw);
          });
          expSchrift(g, 14, 500); g.fillStyle = EXP.t1; expZeilen(g, lz, x + 8, y + 6, 20);
          g.fillStyle = EXP.linie; g.fillRect(x, y + hh - 1, iw, 1);
        } });
      }
    } else if (t.t === "kennzahlen") {
      const sp = Math.max(1, Math.min(4, t.werte.length, Math.floor((iw + 10) / 140)));
      const bw = (iw - (sp - 1) * 10) / sp, reihen = Math.ceil(t.werte.length / sp), bh = 64;
      aus.push({ h: reihen * bh + (reihen - 1) * 10, vor: 10, zeichne: (g, x, y) => {
        t.werte.forEach(([name, wert], i) => {
          const bx = x + (i % sp) * (bw + 10), by = y + Math.floor(i / sp) * (bh + 10);
          g.fillStyle = EXP.bg2; expRund(g, bx, by, bw, bh, 10); g.fill();
          g.textBaseline = "alphabetic"; expSchrift(g, 12.5); g.fillStyle = EXP.t2; g.fillText(name, bx + 12, by + 24);
          expSchrift(g, 20, 700); g.fillStyle = akzText; g.fillText(wert, bx + 12, by + 52, bw - 24);
        });
      } });
    } else if (t.t === "paar") {
      const dw = Math.max(160, iw * 0.35), gap = 16;
      expSchrift(g, 13); const dz = expUmbruch(g, t.dt, dw - 4);
      expSchrift(g, 15); const vz = expUmbruch(g, t.dd, iw - dw - gap);
      // sehr lange Antworten auf mehrere Stücke verteilen (Seitenumbruch)
      const proStueck = Math.max(3, Math.floor((maxH - 140) / 21));
      for (let i = 0; i < vz.length; i += proStueck) {
        const erst = i === 0, letzt = i + proStueck >= vz.length, teil = vz.slice(i, i + proStueck);
        const hh = Math.max(erst ? dz.length * 18 : 0, teil.length * 21) + (erst ? 6 : 0) + (letzt ? 6 : 0);
        aus.push({ h: hh, vor: erst ? (vorPaar ? 0 : 10) : 0, zeichne: (g, x, y) => {
          if (erst) { g.fillStyle = EXP.linie; g.fillRect(x, y, iw, 1); expSchrift(g, 13); g.fillStyle = EXP.t2; expZeilen(g, dz, x, y + 6 + 1.5, 18); }
          expSchrift(g, 15); g.fillStyle = EXP.t1; expZeilen(g, teil, x + dw + gap, y + (erst ? 6 : 0), 21);
        } });
      }
    }
    vorPaar = t.t === "paar"; vorTyp = t.t;
  }
  return aus;
}

/* Kopf des Dokuments: Fläche in der Umfragefarbe mit Titel und Stand */
function exportKopf(g, d, breite) {
  const auf = aufFarbe(d.farbe);
  expSchrift(g, 24, 500); const tz = expUmbruch(g, d.titel, breite - 48);
  expSchrift(g, 14); const uz = expUmbruch(g, d.unter, breite - 48);
  const hh = 22 + tz.length * 30 + 6 + uz.length * 20 + 20;
  return { h: hh, zeichne: (g, x, y) => {
    g.fillStyle = d.farbe; expRund(g, x, y, breite, hh, EXP.r); g.fill();
    g.fillStyle = auf; expSchrift(g, 24, 500); expZeilen(g, tz, x + 24, y + 22, 30);
    g.globalAlpha = 0.88; expSchrift(g, 14); expZeilen(g, uz, x + 24, y + 22 + tz.length * 30 + 6, 20); g.globalAlpha = 1;
  } };
}

/* Karten auf Seiten verteilen; seitenH = Infinity → eine einzige Seite (JPG) */
function exportSeiten(kopfH, karten, oben, ende) {
  const seiten = []; let s, y;
  const neu = () => { s = { stuecke: [], kopf: false }; seiten.push(s); y = oben; };
  neu(); s.kopf = true; y += kopfH + 16;
  for (const k of karten) {
    let seg = null;
    k.forEach((t, i) => {
      const vor = seg ? t.vor : EXP.padT;
      const mit = i === 0 && k[1] ? k[1].vor + k[1].h : 0; // Kartenkopf nie allein am Seitenende
      if (y + vor + t.h + mit + EXP.padB > ende && (seg || y > oben)) {
        if (seg) seg.y1 = y + EXP.padB;
        neu(); seg = null;
      }
      if (!seg) {
        seg = { y0: y, teile: [] }; s.stuecke.push(seg); y += EXP.padT;
        if (i > 0 && k.fort) { seg.teile.push({ t: k.fort, y }); y += k.fort.h + 8; }
      } else y += t.vor;
      seg.teile.push({ t, y }); y += t.h;
    });
    if (seg) { seg.y1 = y + EXP.padB; y = seg.y1 + EXP.abstand; }
  }
  s.ende = y;
  return seiten;
}
function exportZeichnen(g, seite, d, x, breite, kopf, oben) {
  if (seite.kopf) kopf.zeichne(g, x, oben);
  for (const seg of seite.stuecke) {
    g.fillStyle = EXP.karte; expRund(g, x + 0.5, seg.y0 + 0.5, breite - 1, seg.y1 - seg.y0 - 1, EXP.r); g.fill();
    g.strokeStyle = EXP.linie; g.lineWidth = 1; g.stroke();
    for (const { t, y } of seg.teile) t.zeichne(g, x + EXP.padX, y, t.h);
  }
}
function exportVorbereiten(d, breite, maxH) {
  const g = document.createElement("canvas").getContext("2d");
  const iw = breite - 2 * EXP.padX;
  return { kopf: exportKopf(g, d, breite), karten: d.bloecke.map((b) => exportTeile(g, b, iw, d.farbe, maxH)) };
}
const canvasBlob = (c, typ, q) => new Promise((ok, nein) => c.toBlob((b) => (b ? ok(b) : nein(new Error(T("Bild konnte nicht erzeugt werden (zu groß?)")))), typ, q));

async function exportJpg(d) {
  const breite = EXP.seiteB - 2 * EXP.rand, R = EXP.jpgRand;
  const { kopf, karten } = exportVorbereiten(d, breite, Infinity);
  const [s] = exportSeiten(kopf.h, karten, R, Infinity);
  const W = breite + 2 * R, H = Math.ceil(s.ende - EXP.abstand + R);
  // Grenzen der Browser (v. a. iPhone/iPad: ca. 16,7 Mio. Pixel, Kante max. 32 767 px)
  const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);
  const f = Math.min(2, Math.sqrt((webkit ? 16e6 : 100e6) / (W * H)), 32000 / H);
  if (f < 0.6) throw new Error(T("Zu viele Inhalte für ein einzelnes Bild – bitte das PDF verwenden."));
  const c = document.createElement("canvas");
  c.width = Math.round(W * f); c.height = Math.round(H * f);
  const g = c.getContext("2d"); g.scale(f, f);
  g.fillStyle = EXP.bg; g.fillRect(0, 0, W, H);
  exportZeichnen(g, s, d, R, breite, kopf, R);
  const blob = await canvasBlob(c, "image/jpeg", 0.92);
  c.width = c.height = 0;
  return blob;
}

/* ------------------------------------------------------------------ */
/* Echtes Text-PDF: eine Zeichenfläche mit den Canvas-Befehlen, die der */
/* Export nutzt, schreibt aber PDF-Befehle. Schrift Helvetica (PDF-     */
/* Standardschrift, WinAnsi: alle deutschen Zeichen, € „“ – …), Text ist */
/* markier- und durchsuchbar. Sterne werden als Fläche gezeichnet,       */
/* Emojis und andere Sonderzeichen als kleine Bildchen eingefügt.        */
/* ------------------------------------------------------------------ */
const HELV_W = "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500";
const HELV_BW = "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556";
const HELV = { 400: HELV_W.split(",").map(Number), 700: HELV_BW.split(",").map(Number) };
const WINANSI_EXTRA = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89,
  0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96,
  0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
function winAnsi(cp) {
  if ((cp >= 0x20 && cp <= 0x7E) || (cp >= 0xA0 && cp <= 0xFF)) return cp;
  if (cp === 0x09) return 0x20;
  return WINANSI_EXTRA[cp] || 0;
}
const PDF_PX = 595.28 / 794; // CSS-Pixel → Punkt (A4 = 794 × 1123 px)
const pdfZahl = (n) => (Math.round(n * 100) / 100).toString();
function pdfFarbe(f) {
  f = String(f || "#000").trim();
  let m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(f);
  let r, g, b;
  if (m) [r, g, b] = [+m[1], +m[2], +m[3]];
  else {
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(f);
    let x = m ? m[1] : "000000";
    if (x.length === 3) x = x.split("").map((c) => c + c).join("");
    const n = parseInt(x, 16); r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
  }
  return [r, g, b].map((v) => pdfZahl(v / 255)).join(" ");
}
let pdfMessCtx = null;
function pdfFremdBreite(ch, px) {
  if (!pdfMessCtx) pdfMessCtx = document.createElement("canvas").getContext("2d");
  pdfMessCtx.font = `${px}px ${EXP.schrift}`;
  return pdfMessCtx.measureText(ch).width;
}

/* Eine Seite (oder nur zum Messen, dok = null) */
class PdfSeite {
  constructor(dok) {
    this.dok = dok; this.ops = [];
    this.font = "400 12px sans-serif"; this.fillStyle = "#000"; this.strokeStyle = "#000";
    this.lineWidth = 1; this.textAlign = "left"; this.textBaseline = "alphabetic"; this.globalAlpha = 1;
    this._pfad = []; this._px = 0; this._py = 0; this._alpha = 1;
  }
  _schrift() {
    const m = /(\d+)\s+([\d.]+)px/.exec(this.font) || [];
    // halbfett (500) nur bei Überschriften fett, sonst normal – wie in der Ansicht
    const gew = +(m[1] || 400), px = +(m[2] || 12);
    return { fett: gew >= 600 || (gew >= 500 && px >= 16), px };
  }
  // Text in Stücke: WinAnsi-Läufe und Einzelzeichen außerhalb (Emoji, Sterne …)
  _stuecke(text) {
    const aus = [];
    for (const ch of Array.from(String(text))) {
      const code = winAnsi(ch.codePointAt(0));
      const istVariante = /[︎️‍]/.test(ch);
      if (istVariante && aus.length && aus[aus.length - 1].fremd) { aus[aus.length - 1].t += ch; continue; }
      if (code) { const l = aus[aus.length - 1]; if (l && !l.fremd) { l.t += ch; l.codes.push(code); } else aus.push({ t: ch, codes: [code], fremd: false }); }
      else aus.push({ t: ch, fremd: true });
    }
    // Emoji-Folgen mit ZWJ zusammenhalten
    for (let i = aus.length - 1; i > 0; i--) if (aus[i].fremd && aus[i - 1].fremd && /‍$/.test(aus[i - 1].t)) { aus[i - 1].t += aus[i].t; aus.splice(i, 1); }
    return aus;
  }
  _breite(st, s) {
    if (st.fremd) return /^[★☆]$/.test(st.t) ? s.px * 0.9 : pdfFremdBreite(st.t, s.px);
    const w = HELV[s.fett ? 700 : 400];
    return st.codes.reduce((a, c) => a + (w[c - 32] || 556), 0) * s.px / 1000;
  }
  measureText(text) {
    const s = this._schrift();
    return { width: this._stuecke(text).reduce((a, st) => a + this._breite(st, s), 0) };
  }
  _alphaSetzen() {
    if (this._alpha === this.globalAlpha || !this.dok) return;
    this._alpha = this.globalAlpha;
    this.ops.push(`/${this.dok.alpha(this.globalAlpha)} gs`);
  }
  fillText(text, x, y) {
    if (!this.dok) return;
    const s = this._schrift(), stuecke = this._stuecke(text);
    const gesamt = stuecke.reduce((a, st) => a + this._breite(st, s), 0);
    if (this.textAlign === "center") x -= gesamt / 2; else if (this.textAlign === "right" || this.textAlign === "end") x -= gesamt;
    // Grundlinie: „middle“ = Mitte des Geviert wie im Canvas (Helvetica: Oberlänge 718, Unterlänge 207)
    const yb = this.textBaseline === "middle" ? y + s.px * 0.3 : this.textBaseline === "top" ? y + s.px * 0.77 : y;
    this._alphaSetzen();
    const farbe = pdfFarbe(this.fillStyle);
    for (const st of stuecke) {
      const w = this._breite(st, s);
      if (!st.fremd) {
        let str = "";
        for (const c of st.codes) str += c === 40 || c === 41 || c === 92 ? "\\" + String.fromCharCode(c) : c < 128 ? String.fromCharCode(c) : "\\" + c.toString(8).padStart(3, "0");
        this.ops.push(`BT /${s.fett ? "F2" : "F1"} ${pdfZahl(s.px)} Tf ${farbe} rg 1 0 0 -1 ${pdfZahl(x)} ${pdfZahl(yb)} Tm (${str}) Tj ET`);
      } else if (/^[★☆]$/.test(st.t)) {
        this._stern(x + w / 2, yb - s.px * 0.36, s.px * 0.42, st.t === "★", farbe);
      } else {
        const name = this.dok.glyphe(st.t, s.px, this.fillStyle);
        if (name) {
          const gh = s.px * 1.15;
          this.ops.push(`q ${pdfZahl(w)} 0 0 ${pdfZahl(-gh)} ${pdfZahl(x)} ${pdfZahl(yb + s.px * 0.24)} cm /${name} Do Q`);
        }
      }
      x += w;
    }
  }
  _stern(cx, cy, r, voll, farbe) {
    const p = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; p.push(pdfZahl(cx + rr * Math.cos(a)) + " " + pdfZahl(cy + rr * Math.sin(a))); }
    const pfad = p.map((q, i) => q + (i ? " l" : " m")).join(" ") + " h";
    this.ops.push(voll ? `${farbe} rg ${pfad} f` : `${farbe} RG ${pdfZahl(r * 0.12)} w 1 j ${pfad} S`);
  }
  fillRect(x, y, w, h) {
    if (!this.dok) return; this._alphaSetzen();
    this.ops.push(`${pdfFarbe(this.fillStyle)} rg ${pdfZahl(x)} ${pdfZahl(y)} ${pdfZahl(w)} ${pdfZahl(h)} re f`);
  }
  beginPath() { this._pfad = []; }
  moveTo(x, y) { this._pfad.push(`${pdfZahl(x)} ${pdfZahl(y)} m`); this._px = x; this._py = y; }
  lineTo(x, y) { this._pfad.push(`${pdfZahl(x)} ${pdfZahl(y)} l`); this._px = x; this._py = y; }
  closePath() { this._pfad.push("h"); }
  arcTo(x1, y1, x2, y2, r) {
    const x0 = this._px, y0 = this._py;
    const ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (!r || !la || !lb) return this.lineTo(x1, y1);
    const ux = ax / la, uy = ay / la, vx = bx / lb, vy = by / lb;
    const winkel = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (winkel < 1e-6 || Math.abs(winkel - Math.PI) < 1e-6) return this.lineTo(x1, y1);
    const d = r / Math.tan(winkel / 2);
    const t1x = x1 + ux * d, t1y = y1 + uy * d, t2x = x1 + vx * d, t2y = y1 + vy * d;
    const k = (4 / 3) * Math.tan((Math.PI - winkel) / 4) * r;
    this.lineTo(t1x, t1y);
    this._pfad.push(`${pdfZahl(t1x - ux * k)} ${pdfZahl(t1y - uy * k)} ${pdfZahl(t2x - vx * k)} ${pdfZahl(t2y - vy * k)} ${pdfZahl(t2x)} ${pdfZahl(t2y)} c`);
    this._px = t2x; this._py = t2y;
  }
  fill() { if (!this.dok) return; this._alphaSetzen(); this.ops.push(`${pdfFarbe(this.fillStyle)} rg ${this._pfad.join(" ")} f`); }
  stroke() { if (!this.dok) return; this._alphaSetzen(); this.ops.push(`${pdfFarbe(this.strokeStyle)} RG ${pdfZahl(this.lineWidth)} w ${this._pfad.join(" ")} S`); }
  setTransform() {} scale() {}
  inhalt() { return `q ${pdfZahl(PDF_PX)} 0 0 ${pdfZahl(-PDF_PX)} 0 841.89 cm\n` + this.ops.join("\n") + "\nQ"; }
}

/* Ganzes Dokument: Seiten, Schriften, Bildchen, Transparenzen */
class PdfDok {
  constructor() { this.seiten = []; this.glyphen = new Map(); this.alphas = new Map(); }
  neueSeite() { const s = new PdfSeite(this); this.seiten.push(s); return s; }
  alpha(a) { const k = pdfZahl(a); if (!this.alphas.has(k)) this.alphas.set(k, "GS" + this.alphas.size); return this.alphas.get(k); }
  // Sonderzeichen als Bild (RGB + Alpha-Maske), je Zeichen/Farbe einmal
  glyphe(ch, px, farbe) {
    const schl = ch + "|" + farbe;
    if (this.glyphen.has(schl)) return this.glyphen.get(schl).name;
    const groesse = 64, c = document.createElement("canvas");
    const b = Math.max(1, Math.ceil(pdfFremdBreite(ch, groesse))), h = Math.ceil(groesse * 1.15);
    c.width = b; c.height = h;
    const g = c.getContext("2d");
    g.font = `${groesse}px ${EXP.schrift}`; g.fillStyle = farbe; g.textBaseline = "alphabetic";
    g.fillText(ch, 0, Math.round(groesse * 0.91));
    let daten;
    try { daten = g.getImageData(0, 0, b, h).data; } catch (e) { return null; }
    const rgb = new Uint8Array(b * h * 3), maske = new Uint8Array(b * h);
    for (let i = 0, j = 0, k = 0; i < daten.length; i += 4, j += 3, k++) {
      rgb[j] = daten[i]; rgb[j + 1] = daten[i + 1]; rgb[j + 2] = daten[i + 2]; maske[k] = daten[i + 3];
    }
    const name = "G" + this.glyphen.size;
    this.glyphen.set(schl, { name, b, h, rgb, maske });
    return name;
  }
  async bauen(titel) {
    const enc = new TextEncoder(), teile = [], offs = [];
    let pos = 0;
    const add = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; teile.push(b); pos += b.length; };
    let nr = 0; const neu = () => ++nr;
    const obj = (n, ...inhalt) => { offs[n] = pos; add(`${n} 0 obj\n`); inhalt.forEach(add); add("\nendobj\n"); };
    const strom = async (n, dict, daten) => {
      const roh = typeof daten === "string" ? enc.encode(daten) : daten;
      const z = await pdfDeflate(roh);
      obj(n, `<< ${dict}${z ? " /Filter /FlateDecode" : ""} /Length ${(z || roh).length} >>\nstream\n`, z || roh, "\nendstream");
    };
    const katalog = neu(), seitenNr = neu(), info = neu(), f1 = neu(), f2 = neu();
    const seitenObj = this.seiten.map(() => [neu(), neu()]);
    const glyphObj = [...this.glyphen.values()].map((gl) => ({ gl, bild: neu(), maske: neu() }));
    const gsObj = [...this.alphas.entries()].map(([a, name]) => ({ a, name, n: neu() }));
    let hex = "FEFF"; for (let i = 0; i < titel.length; i++) hex += titel.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
    const jetzt = new Date(), zz = (n) => String(n).padStart(2, "0");
    const stamp = `D:${jetzt.getFullYear()}${zz(jetzt.getMonth() + 1)}${zz(jetzt.getDate())}${zz(jetzt.getHours())}${zz(jetzt.getMinutes())}${zz(jetzt.getSeconds())}`;
    const res = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>` +
      (glyphObj.length ? ` /XObject << ${glyphObj.map((o) => `/${o.gl.name} ${o.bild} 0 R`).join(" ")} >>` : "") +
      (gsObj.length ? ` /ExtGState << ${gsObj.map((o) => `/${o.name} ${o.n} 0 R`).join(" ")} >>` : "") + " >>";
    add("%PDF-1.4\n"); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(katalog, `<< /Type /Catalog /Pages ${seitenNr} 0 R /Lang (de-DE) >>`);
    obj(seitenNr, `<< /Type /Pages /Count ${this.seiten.length} /Kids [${seitenObj.map(([p]) => `${p} 0 R`).join(" ")}] >>`);
    obj(info, `<< /Title <${hex}> /Producer (Umfragen-Baukasten) /CreationDate (${stamp}) >>`);
    obj(f1, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(f2, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    for (let i = 0; i < this.seiten.length; i++) {
      const [p, c] = seitenObj[i];
      obj(p, `<< /Type /Page /Parent ${seitenNr} 0 R /MediaBox [0 0 595.28 841.89] /Resources ${res} /Contents ${c} 0 R >>`);
      await strom(c, "", this.seiten[i].inhalt());
    }
    for (const { gl, bild, maske } of glyphObj) {
      await strom(bild, `/Type /XObject /Subtype /Image /Width ${gl.b} /Height ${gl.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${maske} 0 R`, gl.rgb);
      await strom(maske, `/Type /XObject /Subtype /Image /Width ${gl.b} /Height ${gl.h} /ColorSpace /DeviceGray /BitsPerComponent 8`, gl.maske);
    }
    for (const { a, n } of gsObj) obj(n, `<< /Type /ExtGState /ca ${a} /CA ${a} >>`);
    const xref = pos, anzahl = nr + 1;
    add(`xref\n0 ${anzahl}\n0000000000 65535 f \n`);
    for (let i = 1; i < anzahl; i++) add(String(offs[i]).padStart(10, "0") + " 00000 n \n");
    add(`trailer\n<< /Size ${anzahl} /Root ${katalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(teile, { type: "application/pdf" });
  }
}
// zlib-Kompression (PDF FlateDecode); ohne CompressionStream unkomprimiert
async function pdfDeflate(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  } catch (e) { return null; }
}

async function exportPdf(d) {
  const B = EXP.seiteB, H = EXP.seiteH, breite = B - 2 * EXP.rand;
  const ende = H - EXP.randUnten;
  const iw = breite - 2 * EXP.padX, mess = new PdfSeite(null);
  const kopf = exportKopf(mess, d, breite);
  const karten = d.bloecke.map((b) => exportTeile(mess, b, iw, d.farbe, ende - EXP.randOben));
  const seiten = exportSeiten(kopf.h, karten, EXP.randOben, ende);
  const dok = new PdfDok();
  seiten.forEach((seite, i) => {
    const g = dok.neueSeite();
    g.fillStyle = EXP.bg; g.fillRect(0, 0, B, H);
    exportZeichnen(g, seite, d, EXP.rand, breite, kopf, EXP.randOben);
    g.textBaseline = "alphabetic"; expSchrift(g, 11); g.fillStyle = EXP.t2;
    const sz = T(`Seite ${i + 1} von ${seiten.length}`), szw = g.measureText(sz).width;
    let t = d.titel; while (t.length > 1 && g.measureText(t).width > breite - szw - 24) t = t.slice(0, -2) + "…";
    g.fillText(t, EXP.rand, H - 28);
    g.textAlign = "right"; g.fillText(sz, B - EXP.rand, H - 28); g.textAlign = "left";
  });
  return dok.bauen(d.titel);
}

/* Läuft die Karte in der Home-Assistant-App? "android" | "ios" | "" */
function imHaApp() {
  try {
    if (window.externalApp) return "android";
    if (window.webkit && window.webkit.messageHandlers && (window.webkit.messageHandlers.externalBus || window.webkit.messageHandlers.getExternalAuth)) return "ios";
  } catch (e) { /* nichts */ }
  return "";
}

class UmfragenCard extends HTMLElement {
  setConfig(config) {
    this._config = Object.assign({}, config || {});
    this._basis = String(this._config.basis_url || location.origin).replace(/\/+$/, "");
    this._ziele = this._ziele || [];
  }
  set hass(hass) {
    this._hass = hass;
    const lang = sprachCode(hass);
    if (lang !== I18N.lang || (lang !== "de" && !I18N.dict)) i18nLaden(lang).then(() => { if (this.shadowRoot) i18nKnoten(this.shadowRoot); });
    if (!this._gestartet) { this._gestartet = true; this._aufbauen(); this._liste(); this._zieleLaden(); }
  }
  getCardSize() { return 20; }

  /* ---------------- Grundgerüst ---------------- */
  _aufbauen() {
    this.attachShadow({ mode: "open" });
    this.shadowRoot.append(h("style", { html: CSS }), this._root = h("div", { class: "root" }), this._toastEl = h("div", { class: "toast" }));
    i18nBeobachten(this.shadowRoot);
    this._beforeUnload = (e) => { if (this._dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("keydown", (e) => {
      if (!this.isConnected || this._ansicht !== "editor" || !(e.ctrlKey || e.metaKey) || this.shadowRoot.querySelector(".dlg-hg,.vs-hg")) return;
      const ziel = e.composedPath()[0];
      if (ziel && (ziel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ziel.tagName) && !/^(checkbox|radio|color|file)$/.test(ziel.type))) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); this._verlaufSchritt(-1); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); this._verlaufSchritt(1); }
    });
    window.addEventListener("beforeunload", this._beforeUnload);
  }
  connectedCallback() {
    if (this._gestartet && this._hass) this._auffrischen();
    if (!this._sichtbar) {
      this._sichtbar = () => { if (!document.hidden && this.isConnected) this._auffrischen(); };
      document.addEventListener("visibilitychange", this._sichtbar);
    }
  }
  disconnectedCallback() {
    if (this._dirty) this._speichern(true);
    if (this._sichtbar) { document.removeEventListener("visibilitychange", this._sichtbar); this._sichtbar = null; }
  }
  // Liste und Ergebnisse beim Zurückkehren aktualisieren (neue Antworten); den Editor nie
  _auffrischen() {
    if (this.shadowRoot && this.shadowRoot.querySelector(".dlg-hg,.vs-hg")) return;
    if (Date.now() - (this._geladenUm || 0) < 3000) return;
    if (this._ansicht === "liste") this._liste();
    else if (this._ansicht === "ergebnisse" && this._erg && this._erg.info) this._ergebnisse(this._erg.info.id, this._ergTab || "auswertung");
    else if (this._ansicht === "kurzlinks") this._kurzlinks();
  }

  async _ruf(aktion, daten = {}) {
    const { id, ...rest } = daten;   // "id" belongs to the websocket message itself
    const a = (await this._hass.callWS(Object.assign({ type: "survey_builder/call", aktion }, id != null ? { umfrage_id: id } : {}, rest))) || {};
    if ("kurzlinks_aktiv" in a) this._kurzAktiv = !!a.kurzlinks_aktiv;
    if (!a.erfolg) { const f = new Error(a.fehler || "Unbekannter Fehler"); f.antwort = a; throw f; }
    return a;
  }
  // aktion = { text, f } zeigt einen Knopf im Hinweis (z. B. „Rückgängig“)
  _toast(text, fehler = false, aktion = null) {
    const zu = () => (this._toastEl.className = "toast");
    this._toastEl.replaceChildren(...[h("span", null, text),
      aktion ? h("button", { class: "toast-k", onclick: () => { clearTimeout(this._toastT); zu(); aktion.f(); } }, aktion.text) : null].filter(Boolean));
    this._toastEl.className = "toast an" + (fehler ? " fehler" : "") + (aktion ? " mit-k" : "");
    clearTimeout(this._toastT);
    this._toastT = setTimeout(zu, aktion ? 9000 : fehler ? 6000 : 2600);
  }
  _fehler(e) { console.error("[umfragen-card]", e); this._toast("Fehler: " + (e.message || e), true); }
  _zeige(...inhalt) { this._root.replaceChildren(...inhalt); }
  _laden(text = "Lade …") { this._zeige(h("div", { class: "leer" }, h("div", { class: "spinner" }), text)); }

  _dialog({ titel, text, inhalt, knoepfe }) {
    return new Promise((resolve) => {
      const esc = (e) => { if (e.key === "Escape") zu(null); };
      const zu = (w) => { hg.remove(); document.removeEventListener("keydown", esc, true); resolve(w); };
      document.addEventListener("keydown", esc, true);
      const hg = h("div", { class: "dlg-hg", onclick: (e) => { if (e.target === hg) zu(null); } },
        h("div", { class: "dlg", role: "dialog", "aria-modal": "true" },
          titel && h("h3", null, titel),
          text && h("p", null, text),
          inhalt || null,
          h("div", { class: "dlg-k" }, ...(knoepfe || [{ text: "OK", wert: true, haupt: true }]).map((k) =>
            h("button", { class: "btn" + (k.haupt ? " haupt" : "") + (k.gefahr ? " gefahr" : ""), onclick: () => zu(k.wert) }, k.text)))));
      this.shadowRoot.append(hg);
      const f = hg.querySelector("input,textarea,.btn.haupt,.btn.gefahr"); if (f) setTimeout(() => f.focus(), 30);
    });
  }
  _frage(titel, text, ja = "Löschen", gefahr = true) {
    return this._dialog({ titel, text, knoepfe: [{ text: "Abbrechen", wert: false }, { text: ja, wert: true, gefahr, haupt: !gefahr }] });
  }

  async _kopieren(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* Fallback */ }
    try {
      const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0;top:0";
      document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok;
    } catch (e) { return false; }
  }
  _link(info) { return this._basis + info.pfad; }
  _kurzlink(info) { return this._kurzAktiv && info.kurz ? this._basis + "/" + info.kurz : ""; }

  // Feld mit Link und Kopier-Knopf unten links (kopiert nur den Link, nie das Passwort)
  _linkBox(titel, url) {
    const knopf = h("button", { class: "btn klein-t kopier", title: "Link kopieren", "aria-label": titel + " kopieren", onclick: async () => {
      if (await this._kopieren(url)) { knopf.lastChild.textContent = "Link kopiert"; knopf.classList.add("ok"); setTimeout(() => { knopf.lastChild.textContent = "Link kopieren"; knopf.classList.remove("ok"); }, 2000); }
    } }, icon("mdi:content-copy"), h("span", null, "Link kopieren"));
    return h("div", { class: "link-box" },
      h("span", { class: "feld-label" }, titel),
      h("a", { class: "link-text", href: url, target: "_blank", rel: "noopener" }, url.replace(/^https?:\/\//, "")),
      h("div", { class: "link-box-fuss" }, knopf));
  }

  // Zeile mit Passwort und eigenem Kopier-Knopf
  _passwortZeile(pw) {
    return h("div", { class: "pw-zeile" }, icon("mdi:lock-outline"), h("span", null, "Passwort: "), h("strong", { class: "pw-wert" }, pw),
      h("button", { class: "btn klein-t", onclick: async (e) => {
        const knopf = e.currentTarget;
        if (await this._kopieren(pw)) { knopf.textContent = "✓ Passwort kopiert"; setTimeout(() => { knopf.textContent = "Passwort kopieren"; }, 2000); }
      } }, "Passwort kopieren"));
  }

  // QR-Code mit Kurzlink darüber und (wenn gesetzt) Passwort darunter; das heruntergeladene Bild sieht genauso aus
  _qrBox(url, titel, pw) {
    const cb = pw ? h("input", { type: "checkbox", checked: true }) : null;
    const pwEl = pw ? h("div", { class: "qr-pw" }, h("span", null, "Passwort: "), h("strong", null, pw)) : null;
    if (cb) cb.addEventListener("change", () => { pwEl.style.display = cb.checked ? "" : "none"; });
    return h("div", { class: "qr-box" },
      h("div", { class: "qr-bild" }, h("div", { class: "qr-url" }, url.replace(/^https?:\/\//, "")), h("div", { class: "qr", html: qrSvg(url) }), pwEl),
      h("div", { class: "qr-k" },
        h("span", { class: "hilfe" }, "QR-Code zum Ausdrucken oder Zeigen"),
        cb ? h("label", { class: "schalter" }, cb, h("span", { class: "schiene" }), h("span", null, "Passwort im Bild anzeigen")) : null,
        h("button", { class: "btn klein-t", onclick: () => this._qrSpeichern(url, titel, cb && cb.checked ? pw : "") }, icon("mdi:download"), "Als Bild speichern")));
  }

  async _linkZeigen(info) {
    const lang = this._link(info);
    const kurz = this._kurzlink(info);
    const url = kurz || lang;
    const pw = info.passwort || "";
    const knoepfe = [{ text: "Schließen", wert: null }, { text: "Öffnen", wert: "open" }];
    if (navigator.share) knoepfe.splice(1, 0, { text: "Teilen", wert: "share" });
    const pwHinweis = info.passwort_entwurf !== undefined && info.passwort_entwurf !== pw && info.veroeffentlicht_am;
    const w = await this._dialog({
      titel: "Link zur Umfrage",
      inhalt: h("div", { class: "link-dialog" },
        this._linkBox(kurz ? "Kurzlink" : "Link", url),
        kurz ? h("details", { class: "lang-link" }, h("summary", null, "Langer Link"), this._linkBox("Langer Link", lang)) : null,
        pw ? this._passwortZeile(pw) : null,
        pwHinweis ? h("p", { class: "warn-text" }, `Das geänderte Passwort „${info.passwort_entwurf || "(keins)"}“ gilt erst nach dem Veröffentlichen.`) : null,
        this._qrBox(url, info.titel, pw),
        info.status !== "aktiv" ? h("p", { class: "warn-text" }, info.status === "geschlossen" ? "Die Umfrage ist geschlossen – der Link zeigt einen Hinweis statt der Fragen." : "") : null),
      knoepfe,
    });
    if (w === "open") window.open(url, "_blank", "noopener");
    if (w === "share") navigator.share({ title: info.titel, url }).catch(() => {});   // nie mit Passwort
  }

  // QR-Bild: Kurzlink oben, QR-Code, Titel und (wenn übergeben) Passwort unten
  _qrSpeichern(url, titel, passwort = "") {
    const svg = qrSvg(url);
    const bild = new Image();
    bild.onload = () => {
      const c = document.createElement("canvas"); const g = 1200, rand = 80, kopf = 170, qr = g - 2 * rand, fuss = passwort ? 290 : 190;
      c.width = g; c.height = kopf + qr + fuss;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.textAlign = "center";
      const text = (t, schrift, px, farbe, y) => {   // Schrift verkleinern, bis der Text in die Breite passt
        let groesse = px; ctx.font = `${schrift} ${groesse}px Roboto, Arial, sans-serif`;
        while (ctx.measureText(t).width > g - 2 * rand && groesse > 20) { groesse -= 2; ctx.font = `${schrift} ${groesse}px Roboto, Arial, sans-serif`; }
        ctx.fillStyle = farbe; ctx.fillText(t, g / 2, y);
      };
      text(url.replace(/^https?:\/\//, ""), "700", 68, "#141414", 120);
      ctx.drawImage(bild, rand, kopf, qr, qr);
      text(String(titel || "").slice(0, 60), "600", 52, "#141414", kopf + qr + 80);
      if (passwort) text(T("Passwort: ") + passwort, "700", 56, "#141414", kopf + qr + 170);
      c.toBlob((blob) => {
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
        a.download = "QR " + String(titel || "Umfrage").replace(/[\\/:*?"<>|]+/g, "").slice(0, 60) + ".png";
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }, "image/png");
    };
    bild.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  /* ================================================================ */
  /* LISTE                                                            */
  /* ================================================================ */
  async _liste(ablage) {
    this._ansicht = "liste"; this._geladenUm = Date.now();
    this._root.style.removeProperty("--akzent"); this._root.style.removeProperty("--auf-akzent");
    if (ablage) this._ablage = ablage;
    if (!this._ablage) this._ablage = "aktuell";
    this._laden("Lade Umfragen …");
    let daten;
    try { daten = await this._ruf("liste"); } catch (e) {
      this._zeige(h("div", { class: "leer fehler" }, "Umfragen konnten nicht geladen werden: " + (e.message || e),
        h("button", { class: "btn", onclick: () => this._liste() }, "Erneut versuchen")));
      return;
    }
    const alle = daten.umfragen || [];
    const zahl = { aktuell: 0, archiv: 0, papierkorb: 0 };
    for (const u of alle) zahl[u.ablage || "aktuell"]++;
    const ab = this._ablage;
    const liste = alle.filter((u) => (u.ablage || "aktuell") === ab);
    if (ab === "archiv") liste.sort((x, y) => (y.archiviert_am || "").localeCompare(x.archiviert_am || ""));
    if (ab === "papierkorb") liste.sort((x, y) => (y.papierkorb_am || "").localeCompare(x.papierkorb_am || ""));

    const kopf = h("div", { class: "kopf" },
      h("div", { class: "kopf-titel" }, h("h1", null, "Umfragen")),
      h("div", { class: "kopf-k" },
        h("button", { class: "btn", title: "Einstellungen des Baukastens", onclick: () => this._einstellungen() }, icon("mdi:cog-outline"), h("span", { class: "nur-breit" }, "Einstellungen")),
        h("button", { class: "btn", title: "Eigene Kurzlinks erstellen und alle Kurzlinks verwalten", onclick: () => this._kurzlinks() }, icon("mdi:link-variant"), "Kurzlinks"),
        ab === "papierkorb"
          ? h("button", { class: "btn gefahr-t", disabled: !liste.length, onclick: () => this._papierkorbLeeren(liste.length) }, icon("mdi:delete-forever-outline"), "Papierkorb leeren")
          : h("button", { class: "btn haupt", onclick: () => this._neu() }, icon("mdi:plus"), "Neue Umfrage")));
    const reiter = [["aktuell", "Aktuell", "mdi:clipboard-text-outline"], ["archiv", "Archiv", "mdi:archive-outline"], ["papierkorb", "Papierkorb", "mdi:delete-outline"]];
    const tabs = h("div", { class: "seg tabs ablage-tabs" }, ...reiter.map(([k, n, i]) =>
      h("button", { class: ab === k ? "an" : "", onclick: () => this._liste(k) }, icon(i), h("span", null, n), zahl[k] ? h("span", { class: "tab-zahl" }, String(zahl[k])) : null)));
    const inhalt = [kopf, tabs];
    if (!daten.vorlage_da) inhalt.push(h("div", { class: "hinweis warn" }, "Die Seitenvorlage /config/umfragen/vorlage.html fehlt – Veröffentlichen ist erst möglich, wenn sie da ist."));
    if (ab === "archiv" && liste.length) inhalt.push(h("div", { class: "hinweis info" }, "Archivierte Umfragen sind geschlossen. Ergebnisse bleiben vollständig erhalten. „Wiederherstellen“ holt eine Umfrage zurück zu „Aktuell“."));
    if (ab === "papierkorb" && liste.length) inhalt.push(h("div", { class: "hinweis warn" }, "Umfragen im Papierkorb sind offline (Link funktioniert nicht), aber samt Bildern und Antworten noch vollständig da. Endgültig weg sind sie erst, wenn du sie hier löschst."));
    if (!liste.length) {
      const leer = {
        aktuell: [icon("mdi:clipboard-text-outline"), h("p", null, zahl.archiv || zahl.papierkorb ? "Keine aktuellen Umfragen." : "Noch keine Umfragen."), h("button", { class: "btn haupt", onclick: () => this._neu() }, "Neue Umfrage erstellen")],
        archiv: [icon("mdi:archive-outline"), h("p", null, "Das Archiv ist leer."), h("span", { class: "hilfe" }, "Fertige Umfragen archivierst du mit dem Knopf „Archivieren“ an der Umfrage.")],
        papierkorb: [icon("mdi:delete-empty-outline"), h("p", null, "Der Papierkorb ist leer.")],
      }[ab];
      inhalt.push(h("div", { class: "leer gross" }, ...leer));
    } else {
      inhalt.push(h("div", { class: "liste" }, ...liste.map((u) => this._listenEintrag(u))));
    }
    this._zeige(...inhalt);
  }

  /* ================================================================ */
  /* EINSTELLUNGEN                                                    */
  /* ================================================================ */
  async _einstellungen() {
    this._ansicht = "einstellungen"; this._geladenUm = Date.now();
    this._laden("Lade Einstellungen …");
    let r;
    try { r = await this._ruf("einstellungen_lesen"); } catch (e) { this._fehler(e); return this._liste(); }
    const e = Object.assign({ base_url: "", language: "", panel_title: "", panel_icon: "mdi:clipboard-text-outline" }, r.einstellungen);
    const info = r.info || {};
    const ziele = (r.ziele || []).map((z) => Object.assign({}, z, { eigen: z.name !== z.standard_name ? z.name : "" }));

    const abschnitt = (sym, titel, text, ...inhalt) => h("section", { class: "einst" },
      h("h2", null, icon(sym), titel), text ? h("p", { class: "hilfe" }, text) : null, ...inhalt);

    // eigene Textfelder: this._text() würde die Selbstspeicherung des Editors auslösen
    const feld = (key, { placeholder = "", max = 200, beiAenderung } = {}) => {
      const el = h("input", { class: "eingabe", type: "text", placeholder, maxlength: max, value: e[key] || "" });
      el.addEventListener("input", () => { e[key] = el.value; if (beiAenderung) beiAenderung(el.value); });
      return el;
    };
    const adresse = feld("base_url", { placeholder: info.adresse || "https://", max: 200 });
    const sprache = h("select", { class: "eingabe" },
      ...[["", "Wie Home Assistant"], ["de", "Deutsch"], ["en", "English"]].map(([w, n]) => h("option", { value: w, selected: e.language === w }, n)));
    sprache.addEventListener("change", () => { e.language = sprache.value; });
    const titel = feld("panel_title", { placeholder: "Umfragen", max: 40 });
    const vorschau = h("span", { class: "einst-symbol" }, icon(e.panel_icon));
    const symbol = feld("panel_icon", { placeholder: "mdi:clipboard-text-outline", max: 80,
      beiAenderung: (w) => setze(vorschau, icon(/^[a-z0-9-]+:[a-z0-9-]+$/.test(w) ? w : "mdi:help-circle-outline")) });

    const zielZeile = (z) => {
      const stern = h("button", { class: "ben-stern" + (z.stern ? " an" : ""), title: "Markierte Ziele stehen in der Auswahl ganz oben", "aria-label": "Stern",
        onclick: () => { z.stern = !z.stern; setze(stern, icon(z.stern ? "mdi:star" : "mdi:star-outline")); stern.classList.toggle("an", z.stern); } }, icon(z.stern ? "mdi:star" : "mdi:star-outline"));
      const eigen = h("input", { class: "eingabe", type: "text", maxlength: 40, placeholder: z.standard_name, value: z.eigen || "", "aria-label": "Eigener Name" });
      eigen.addEventListener("input", () => { z.eigen = eigen.value; });
      const cb = h("input", { type: "checkbox", checked: z.sichtbar });
      cb.addEventListener("change", () => { z.sichtbar = cb.checked; });
      return h("div", { class: "ziel-zeile" }, stern, eigen,
        h("label", { class: "schalter" }, cb, h("span", { class: "schiene" }), h("span", null, "In der Auswahl")),
        h("span", { class: "hilfe ziel-id" }, z.art === "dienst" ? "notify." + z.id : z.id));
    };

    const infoZeile = (k, v) => [h("dt", null, k), h("dd", null, v)];
    const speichern = async () => {
      const daten = { base_url: e.base_url, language: e.language, panel_title: e.panel_title, panel_icon: e.panel_icon,
        notify: { hidden: ziele.filter((z) => z.art !== "entitaet" && !z.sichtbar).map((z) => z.id), shown: ziele.filter((z) => z.art === "entitaet" && z.sichtbar).map((z) => z.id), starred: ziele.filter((z) => z.stern).map((z) => z.id),
          names: Object.fromEntries(ziele.filter((z) => z.eigen && z.eigen.trim() && z.eigen.trim() !== z.standard_name).map((z) => [z.id, z.eigen.trim()])) } };
      try {
        const a = await this._ruf("einstellungen_speichern", { daten });
        // Adresse, Sprache und Seitenleiste laden die Integration neu: kurz warten, bis sie wieder da ist
        let neu = null;
        for (let versuch = 0; versuch < 8 && !neu; versuch++) {
          if (versuch || a.neu_geladen) await new Promise((w) => setTimeout(w, 700));
          try { neu = await this._ruf("einstellungen_lesen"); } catch (err) { /* noch nicht geladen */ }
        }
        if (neu && neu.info) this._basis = String(neu.info.adresse || location.origin).replace(/\/+$/, "");
        this._zieleLaden();
        this._toast("Einstellungen gespeichert");
        this._liste();
      } catch (err) { this._fehler(err); }
    };

    const kopf = h("div", { class: "kopf" },
      h("button", { class: "btn icon", title: "Zurück", "aria-label": "Zurück zur Liste", onclick: () => this._liste() }, icon("mdi:arrow-left")),
      h("div", { class: "kopf-titel" }, h("h1", null, "Einstellungen")));
    this._zeige(kopf, h("div", { class: "einst-liste" },
      abschnitt("mdi:web", "Allgemein", "Wie die öffentlichen Umfrageseiten und ihre Links aussehen.",
        this._feld("Öffentliche Adresse", adresse, "Damit werden Links, QR-Codes und die Vorschau beim Teilen gebaut. Nur Schema und Hostname, ohne Pfad (z. B. deine eigene Domain oder die Nabu-Casa-Adresse). Leer = externe URL von Home Assistant."),
        this._feld("Sprache der öffentlichen Seiten", sprache, "Knöpfe und Hinweise auf den Umfrageseiten, die Passwortseite von Kurzlinks und die Seite „nicht gefunden“. Die Sprache dieser Oberfläche richtet sich nach deinem Benutzerprofil.")),
      abschnitt("mdi:dock-left", "Seitenleiste", "Der Eintrag dieser Seite in der Seitenleiste von Home Assistant.",
        this._feld("Name", titel, "Leer = „Umfragen“ (auf Englisch „Surveys“)."),
        this._feld("Symbol", h("div", { class: "einst-symbol-feld" }, vorschau, symbol), "Name eines Symbols, wie du ihn aus Home Assistant kennst (z. B. mdi:clipboard-text-outline).")),
      abschnitt("mdi:bell-outline", "Push-Nachrichten", "Alle Benachrichtigungsdienste und -entitäten von Home Assistant. Hier legst du fest, welche in der Auswahl „Push-Nachricht bei neuer Antwort an“ erscheinen (standardmäßig alle Dienste; Entitäten sind ausgeschaltet) und wie sie heißen. Den Stern kannst du auch direkt in der Auswahl setzen: markierte Ziele stehen dort ganz oben.",
        ziele.length ? h("div", { class: "ziel-liste" }, ...ziele.map(zielZeile)) : h("p", { class: "hinweis info" }, "Es wurden keine Benachrichtigungsdienste gefunden. Richte z. B. die Home-Assistant-App auf deinem Handy ein, dann erscheint sie hier.")),
      abschnitt("mdi:information-outline", "Information", "Zum Nachschauen. Die Einstellungen werden zusätzlich als Datei im Datenordner gesichert und bei einer Neuinstallation wieder übernommen.",
        h("dl", { class: "info-liste" },
          ...infoZeile("Version", info.version || ""),
          ...infoZeile("Adresse der Umfragen", info.adresse || this._basis),
          ...infoZeile("Adresse für Antworten", info.webhook || ""),
          ...infoZeile("Ordner mit Umfragen und Antworten", info.daten || ""),
          ...infoZeile("Ordner mit den öffentlichen Seiten", info.seiten || "")))),
      h("div", { class: "aktionsleiste" },
        h("div", { class: "aktionsleiste-l" }),
        h("div", { class: "aktionsleiste-k" },
          h("button", { class: "btn", onclick: () => this._liste() }, icon("mdi:close"), "Abbrechen"),
          h("button", { class: "btn haupt", onclick: speichern }, icon("mdi:content-save-outline"), "Speichern"))));
  }

  /* ================================================================ */
  /* KURZLINKS: eigene Links (Ziel-Adresse) + Kurzlinks der Umfragen   */
  /* ================================================================ */
  _kurzUrl(code) { return this._basis + "/" + code; }

  async _kurzlinks(tab) {
    this._ansicht = "kurzlinks"; this._geladenUm = Date.now();
    this._root.style.removeProperty("--akzent"); this._root.style.removeProperty("--auf-akzent");
    if (tab) this._kurzTab = tab;
    if (!this._kurzTab) this._kurzTab = "eigene";
    if (!this._kurzDaten) this._laden("Lade Kurzlinks …");
    let r;
    try { r = await this._ruf("links_liste"); } catch (e) {
      this._zeige(h("div", { class: "leer fehler" }, "Kurzlinks konnten nicht geladen werden: " + (e.message || e),
        h("button", { class: "btn", onclick: () => this._kurzlinks() }, "Erneut versuchen"),
        h("button", { class: "btn", onclick: () => this._liste() }, "Zurück")));
      return;
    }
    this._kurzDaten = r;
    const eigene = (r.eigene || []).filter((l) => !l.geloescht);
    const pk = (r.eigene || []).filter((l) => l.geloescht).sort((a, b) => (b.geloescht || "").localeCompare(a.geloescht || ""));
    const umfr = r.umfragen || [];
    if (this._kurzTab === "papierkorb" && !pk.length) this._kurzTab = "eigene";
    const tab_ = this._kurzTab;
    const kopf = h("div", { class: "kopf" },
      h("button", { class: "btn icon", title: "Zurück", "aria-label": "Zurück zu den Umfragen", onclick: () => this._liste() }, icon("mdi:arrow-left")),
      h("div", { class: "kopf-titel" }, h("h1", null, "Kurzlinks")),
      h("button", { class: "btn haupt", onclick: () => this._kurzlinkNeu() }, icon("mdi:plus"), "Neuer Kurzlink"));
    const reiter = [["eigene", "Eigene", "mdi:link-variant", eigene.length], ["umfragen", "Umfragen", "mdi:clipboard-text-outline", umfr.filter((u) => u.erreichbar).length],
      ["papierkorb", "Papierkorb", "mdi:delete-outline", pk.length]].filter((x) => x[0] !== "papierkorb" || pk.length);
    const tabs = h("div", { class: "seg tabs ablage-tabs" }, ...reiter.map(([k, n, i, z]) =>
      h("button", { class: tab_ === k ? "an" : "", onclick: () => this._kurzlinks(k) }, icon(i), h("span", null, n), z ? h("span", { class: "tab-zahl" }, String(z)) : null)));
    const inhalt = [kopf, tabs];
    if (!this._kurzAktiv) inhalt.push(h("div", { class: "hinweis warn" }, "Die Integration „umfrage_kurzlink“ ist nicht aktiv – Kurzlinks funktionieren erst, wenn sie geladen ist."));
    if (tab_ === "eigene") {
      if (!eigene.length) inhalt.push(h("div", { class: "leer gross" }, icon("mdi:link-variant-plus"), h("p", null, "Noch keine eigenen Kurzlinks."),
        h("span", { class: "hilfe" }, "Aus einer langen Adresse (z. B. Google-Formular, Dropbox-Ordner, Vereinsseite) wird ein kurzer Link wie " + this._basis.replace(/^https?:\/\//, "") + "/ab3k."),
        h("button", { class: "btn haupt", onclick: () => this._kurzlinkNeu() }, icon("mdi:plus"), "Neuer Kurzlink")));
      else inhalt.push(h("div", { class: "liste" }, ...eigene.map((l) => this._kurzEintrag(l))));
    } else if (tab_ === "umfragen") {
      if (!umfr.length) inhalt.push(h("div", { class: "leer gross" }, icon("mdi:clipboard-text-outline"), h("p", null, "Noch keine Umfragen mit Kurzlink.")));
      else inhalt.push(h("div", { class: "liste" }, ...umfr.map((u) => this._kurzUmfrageEintrag(u))));
    } else {
      inhalt.push(h("div", { class: "hinweis warn" }, "Kurzlinks im Papierkorb funktionieren nicht mehr, ihr Name bleibt aber reserviert. Endgültig weg sind sie erst, wenn du sie hier löschst."));
      inhalt.push(h("div", { class: "liste" }, ...pk.map((l) => this._kurzEintrag(l))));
    }
    inhalt.push(h("p", { class: "hilfe kurz-fuss" }, "Klicks werden alle 2 Minuten aktualisiert. Auch Link-Vorschauen (z. B. WhatsApp) zählen als Klick."));
    this._zeige(...inhalt);
  }

  _klickMeta(x) {
    return [h("span", null, icon("mdi:cursor-default-click-outline"), `${x.klicks || 0} ${x.klicks === 1 ? "Klick" : "Klicks"}`),
      x.zuletzt ? h("span", null, icon("mdi:clock-outline"), "zuletzt " + datum(x.zuletzt)) : null];
  }

  _kurzEintrag(l) {
    const url = this._kurzUrl(l.code);
    const imPk = !!l.geloescht;
    const ziel = l.ziel.replace(/^https?:\/\//, "");
    const knoepfe = imPk ? [
      h("button", { class: "btn", onclick: () => this._kurzAktion("link_wiederherstellen", l, "Wiederhergestellt") }, icon("mdi:restore"), "Wiederherstellen"),
      h("button", { class: "btn gefahr-t", onclick: () => this._kurzEndgueltig(l) }, icon("mdi:delete-forever-outline"), "Endgültig löschen"),
    ] : [
      h("button", { class: "btn", onclick: () => this._kurzZeigen(l.titel || ziel, url, l.passwort || "") }, icon("mdi:qrcode"), "Link & QR"),
      h("button", { class: "btn", onclick: () => this._kurzlinkBearbeiten(l) }, icon("mdi:pencil"), "Bearbeiten"),
      h("button", { class: "btn", title: l.aktiv ? "Link vorübergehend abschalten" : "Link wieder einschalten",
        onclick: () => this._kurzAktion("link_aendern", l, l.aktiv ? "Pausiert – der Link zeigt jetzt „nicht gefunden“" : "Wieder aktiv", { aktiv: !l.aktiv }) },
        icon(l.aktiv ? "mdi:pause-circle-outline" : "mdi:play-circle-outline"), l.aktiv ? "Pausieren" : "Aktivieren"),
      h("button", { class: "btn", onclick: () => this._kurzPapierkorb(l) }, icon("mdi:delete-outline"), "Löschen"),
    ];
    return h("div", { class: "eintrag kurz-e" + (imPk ? " papierkorb" : "") },
      h("div", { class: "eintrag-oben" },
        h("div", { class: "eintrag-titel" },
          h("h2", null, l.titel || ziel),
          h("div", { class: "kurz-zeile" },
            imPk ? h("span", { class: "link-text aus" }, url.replace(/^https?:\/\//, "")) : this._kopierLink(url, l.passwort),
            h("span", { class: "chip " + (imPk ? "geschlossen" : l.aktiv ? "aktiv" : "neutral") }, imPk ? "Im Papierkorb" : l.aktiv ? "Aktiv" : "Pausiert")),
          h("a", { class: "kurz-ziel", href: l.ziel, target: "_blank", rel: "noopener noreferrer", title: l.ziel }, icon("mdi:arrow-right-bottom"), ziel))),
      h("div", { class: "meta" }, l.passwort ? h("span", { class: "pw-meta" }, icon("mdi:lock-outline"), "Passwort: ", h("strong", null, l.passwort)) : null,
        ...this._klickMeta(l), h("span", null, icon("mdi:calendar-plus"), "erstellt " + datum(l.erstellt, false)),
        imPk ? h("span", null, icon("mdi:delete-clock-outline"), "gelöscht " + datum(l.geloescht)) : null),
      h("div", { class: "eintrag-k" }, ...knoepfe));
  }

  _kurzUmfrageEintrag(u) {
    const url = this._kurzUrl(u.code);
    const chip = !u.erreichbar
      ? (u.ablage === "papierkorb" ? ["geschlossen", "Papierkorb – Link aus"] : ["neutral", "Entwurf – Link noch nicht aktiv"])
      : u.ablage === "archiv" ? ["neutral", "Archiv – zeigt „geschlossen“"]
      : u.status === "aktiv" ? ["aktiv", "Aktiv"] : ["geschlossen", "Geschlossen"];
    return h("div", { class: "eintrag kurz-e" + (u.erreichbar ? "" : " papierkorb") },
      h("div", { class: "eintrag-oben" },
        h("div", { class: "eintrag-titel" },
          h("h2", null, u.titel),
          h("div", { class: "kurz-zeile" }, u.erreichbar ? this._kopierLink(url) : h("span", { class: "link-text aus" }, url.replace(/^https?:\/\//, "")),
            h("span", { class: "chip " + chip[0] }, chip[1])))),
      h("div", { class: "meta" }, ...this._klickMeta(u)),
      h("div", { class: "eintrag-k" },
        u.erreichbar ? h("button", { class: "btn", onclick: () => this._kurzZeigen(u.titel, url) }, icon("mdi:qrcode"), "Link & QR") : null,
        u.ablage === "aktuell" ? h("button", { class: "btn", onclick: () => this._editor(u.id) }, icon("mdi:pencil"), "Umfrage bearbeiten")
          : h("button", { class: "btn", onclick: () => { this._ablage = u.ablage; this._liste(u.ablage); } }, icon("mdi:open-in-app"), u.ablage === "archiv" ? "Zum Archiv" : "Zum Papierkorb")));
  }

  // Kurzlink als Text mit Kopier-Knopf daneben
  _kopierLink(url, passwort = "") {
    const k = h("button", { class: "btn icon klein-k", title: "Kurzlink kopieren", "aria-label": "Kurzlink kopieren", onclick: async (e) => {
      e.stopPropagation();
      if (await this._kopieren(url)) { this._toast("Kurzlink kopiert"); }   // nur der Link, das Passwort kopiert man getrennt
    } }, icon("mdi:content-copy"));
    return h("span", { class: "kopier-link" }, h("a", { class: "link-text", href: url, target: "_blank", rel: "noopener" }, url.replace(/^https?:\/\//, "")), k);
  }

  async _kurzZeigen(titel, url, passwort = "") {
    const knoepfe = [{ text: "Schließen", wert: null }, { text: "Öffnen", wert: "open" }];
    if (navigator.share) knoepfe.splice(1, 0, { text: "Teilen", wert: "share" });
    const w = await this._dialog({
      titel: titel || "Kurzlink",
      inhalt: h("div", { class: "link-dialog" },
        this._linkBox("Kurzlink", url),
        passwort ? this._passwortZeile(passwort) : null,
        this._qrBox(url, titel, passwort)),
      knoepfe,
    });
    if (w === "open") window.open(url, "_blank", "noopener");
    if (w === "share") navigator.share({ title: titel, url }).catch(() => {});   // nie mit Passwort
  }

  // Formular für neuen / geänderten Kurzlink; liefert {ziel, titel, code} oder null
  async _kurzFormular({ titel, l }) {
    const basis = this._basis.replace(/^https?:\/\//, "");
    const ziel = h("input", { type: "url", class: "eingabe", placeholder: "https://…", value: l ? l.ziel : "", inputmode: "url", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const name = h("input", { type: "text", class: "eingabe", placeholder: "z. B. Kegeln 2026 (nur für dich sichtbar)", value: l ? l.titel || "" : "", maxlength: 200 });
    const code = h("input", { type: "text", class: "eingabe kurz-code", placeholder: "leer = zufällig (z. B. ab3k)", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: 30 });
    const codeHilfe = h("span", { class: "hilfe" }, "Optional. 3–30 Zeichen: a–z, 0–9, Bindestrich – mit mindestens einer Ziffer, z. B. kegeln26.");
    const pw = h("input", { type: "text", class: "eingabe", placeholder: "kein Passwort – Link für alle offen", value: l ? l.passwort || "" : "", maxlength: 100,
      autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const pwZufall = h("button", { type: "button", class: "btn", title: "Zufälliges Passwort", onclick: () => {
      const z = "abcdefghkmnpqrstuvwxyz23456789"; let x = ""; for (const b of crypto.getRandomValues(new Uint8Array(8))) x += z[b % z.length]; pw.value = x; } },
      icon("mdi:dice-5-outline"), h("span", { class: "nur-breit" }, "Zufällig"));
    const meldung = h("p", { class: "warn-text" });
    const pruefen = () => {
      const c = code.value.trim().toLowerCase();
      if (c !== code.value) { const p = code.selectionStart; code.value = c; try { code.setSelectionRange(p, p); } catch (e) { /* egal */ } }
      const ok = !c || /^(?=[a-z0-9-]*[0-9])[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(c);
      codeHilfe.classList.toggle("warn-text", !ok);
      return ok;
    };
    code.addEventListener("input", pruefen);
    const inhalt = h("div", { class: "felder kurz-form" },
      h("label", { class: "feld" }, h("span", { class: "feld-label" }, "Ziel-Adresse"), ziel),
      h("label", { class: "feld" }, h("span", { class: "feld-label" }, "Bezeichnung (optional)"), name),
      l ? h("div", { class: "feld" }, h("span", { class: "feld-label" }, "Kurzlink"), h("span", null, basis + "/" + l.code),
          h("span", { class: "hilfe" }, "Der Kurzlink selbst bleibt gleich – sonst würden schon verschickte Links nicht mehr gehen."))
        : h("div", { class: "feld" }, h("span", { class: "feld-label" }, "Wunschname"),
          h("div", { class: "kurz-praefix" }, h("span", null, basis + "/"), code), codeHilfe),
      h("div", { class: "feld" }, h("span", { class: "feld-label" }, icon("mdi:lock-outline"), " Passwort (optional)"),
        h("div", { class: "reihe" }, pw, pwZufall),
        h("span", { class: "hilfe" }, "Mit Passwort sieht man beim Öffnen zuerst eine Passwortabfrage – das Ziel wird erst danach angezeigt. Nach 8 Fehlversuchen ist für 10 Minuten Pause.")),
      meldung);
    setTimeout(() => ziel.focus(), 60);
    for (;;) {
      const w = await this._dialog({ titel, inhalt, knoepfe: [{ text: "Abbrechen", wert: false }, { text: l ? "Speichern" : "Kurzlink erstellen", wert: true, haupt: true }] });
      if (!w) return null;
      if (!ziel.value.trim()) { meldung.textContent = "Bitte eine Ziel-Adresse eingeben."; continue; }
      if (!l && !pruefen()) { meldung.textContent = "Der Wunschname passt nicht – siehe Hinweis darunter."; continue; }
      const daten = { ziel: ziel.value.trim(), titel: name.value.trim(), passwort: pw.value.trim() };
      if (!l && code.value.trim()) daten.code = code.value.trim();
      try {
        return await this._ruf(l ? "link_aendern" : "link_neu", { daten: l ? Object.assign({ code: l.code }, daten) : daten });
      } catch (e) { meldung.textContent = e.message || String(e); }
    }
  }

  async _kurzlinkNeu() {
    const r = await this._kurzFormular({ titel: "Neuer Kurzlink" });
    if (!r || !r.link) return;
    const url = this._kurzUrl(r.link.code);
    const pw = r.link.passwort || "";
    this._kurzTab = "eigene";
    this._kurzlinks();
    this._kurzZeigen(r.link.titel || r.link.ziel.replace(/^https?:\/\//, ""), url, pw);
  }
  async _kurzlinkBearbeiten(l) {
    const r = await this._kurzFormular({ titel: "Kurzlink bearbeiten", l });
    if (r) { this._toast("Gespeichert"); this._kurzlinks(); }
  }
  async _kurzAktion(aktion, l, text, extra = {}) {
    try { await this._ruf(aktion, { daten: Object.assign({ code: l.code }, extra) }); this._toast(text); this._kurzlinks(); } catch (e) { this._fehler(e); }
  }
  async _kurzPapierkorb(l) {
    try {
      await this._ruf("link_papierkorb", { daten: { code: l.code } });
      this._kurzlinks();
      this._toast("In den Papierkorb gelegt", false, { text: "Rückgängig", f: () => this._kurzAktion("link_wiederherstellen", l, "Wiederhergestellt") });
    } catch (e) { this._fehler(e); }
  }
  async _kurzEndgueltig(l) {
    if (!(await this._frage("Kurzlink endgültig löschen?", `${this._kurzUrl(l.code).replace(/^https?:\/\//, "")} wird gelöscht und kann danach neu vergeben werden. Das lässt sich nicht rückgängig machen.`, "Endgültig löschen"))) return;
    this._kurzAktion("link_endgueltig", l, "Endgültig gelöscht");
  }

  _listenEintrag(u) {
    const ab = u.ablage || "aktuell";
    const veroeff = !!u.veroeffentlicht_am;
    const anzahl = (n) => `${n} ${n === 1 ? "Antwort" : "Antworten"}`;
    const meta = [
      h("span", null, icon("mdi:account-multiple-outline"), u.max_antworten ? `${u.antworten} von ${u.max_antworten} Plätzen` : anzahl(u.antworten)),
      u.benachrichtigung && u.benachrichtigung.length ? h("span", { title: "Push bei neuer Antwort" }, icon("mdi:bell-ring-outline"),
        u.benachrichtigung.map((id) => this._zielName(id)).join(" & ")) : null,
      u.antworten_papierkorb ? h("span", null, icon("mdi:delete-outline"), `${u.antworten_papierkorb} im Papierkorb`) : null,
      u.passwort ? h("span", { class: "pw-meta" }, icon("mdi:lock-outline"), "Passwort: ", h("strong", null, u.passwort)) : null,
      ab === "aktuell" && u.frist ? h("span", null, icon("mdi:calendar-clock"), "bis " + datum(u.frist, !u.frist.endsWith("23:59"))) : null,
      ab === "aktuell" ? h("span", null, icon("mdi:pencil-outline"), datum(u.geaendert)) : null,
      ab === "archiv" ? h("span", null, icon("mdi:archive-outline"), "archiviert " + datum(u.archiviert_am, false)) : null,
      ab === "papierkorb" ? h("span", null, icon("mdi:delete-clock-outline"), "gelöscht " + datum(u.papierkorb_am)) : null,
    ];
    let menue = [];
    if (ab === "aktuell") menue = [
      { t: "Vorschau", i: "mdi:eye-outline", f: () => this._vorschauVon(u.id) },
      veroeff && u.status_gesetzt === "aktiv" && u.status === "aktiv" ? { t: "Umfrage schließen", i: "mdi:lock-outline", f: () => this._status(u, "geschlossen") } : null,
      veroeff && (u.status_gesetzt === "geschlossen") ? { t: "Wieder öffnen", i: "mdi:lock-open-outline", f: () => this._status(u, "aktiv") } : null,
      { t: "Duplizieren", i: "mdi:content-copy", f: () => this._duplizieren(u) },
      u.antworten ? { t: "Ergebnisse in den Papierkorb", i: "mdi:delete-sweep-outline", f: () => this._ergebnisseLoeschen(u, () => this._liste()), g: true } : null,
      { t: "Umfrage in den Papierkorb", i: "mdi:delete-outline", f: () => this._loeschen(u), g: true },
    ];
    if (ab === "archiv") menue = [
      { t: "Vorschau", i: "mdi:eye-outline", f: () => this._vorschauVon(u.id) },
      { t: "Duplizieren (als neuer Entwurf)", i: "mdi:content-copy", f: () => this._duplizieren(u) },
      { t: "Umfrage in den Papierkorb", i: "mdi:delete-outline", f: () => this._loeschen(u), g: true },
    ];
    menue = menue.filter(Boolean);
    let mehr = null;
    if (menue.length) {
      mehr = h("div", { class: "menue" });
      const zu = () => { mehr.classList.remove("offen"); document.removeEventListener("click", aussen, true); };
      const aussen = (e) => { if (!e.composedPath().includes(mehr)) zu(); };
      mehr.append(
        h("button", { class: "btn icon", title: "Mehr", "aria-label": "Mehr Aktionen", onclick: () => {
          if (mehr.classList.toggle("offen")) document.addEventListener("click", aussen, true); else zu();
        } }, icon("mdi:dots-vertical")),
        h("div", { class: "menue-liste" }, ...menue.map((m) => h("button", { class: m.g ? "gefahr" : "", onclick: () => { zu(); m.f(); } }, icon(m.i), m.t))));
    }
    const ergBtn = h("button", { class: "btn", onclick: () => this._ergebnisse(u.id) }, icon("mdi:chart-bar"), "Ergebnisse", u.antworten ? h("span", { class: "badge" }, String(u.antworten)) : null);
    const knoepfe = {
      aktuell: [
        h("button", { class: "btn", disabled: !veroeff, title: veroeff ? "Link anzeigen und kopieren" : "Erst veröffentlichen", onclick: () => this._linkZeigen(u) }, icon("mdi:link-variant"), "Link"),
        h("button", { class: "btn", onclick: () => this._editor(u.id) }, icon("mdi:pencil"), "Bearbeiten"),
        ergBtn,
        h("button", { class: "btn", title: "Fertige Umfrage ins Archiv legen", onclick: () => this._archivieren(u) }, icon("mdi:archive-arrow-down-outline"), "Archivieren"),
      ],
      archiv: [ergBtn, h("button", { class: "btn", onclick: () => this._wiederherstellen(u) }, icon("mdi:archive-arrow-up-outline"), "Wiederherstellen")],
      papierkorb: [ergBtn, h("button", { class: "btn", onclick: () => this._wiederherstellen(u) }, icon("mdi:restore"), "Wiederherstellen"),
        h("button", { class: "btn gefahr-t", onclick: () => this._endgueltig(u) }, icon("mdi:delete-forever-outline"), "Endgültig löschen")],
    }[ab];

    return h("div", { class: "eintrag" + (ab !== "aktuell" ? " " + ab : "") },
      h("div", { class: "eintrag-oben" },
        h("div", { class: "eintrag-titel", onclick: () => (ab === "aktuell" ? this._editor(u.id) : this._ergebnisse(u.id)) },
          h("h2", null, u.titel || "Ohne Titel"),
          h("div", { class: "chips" },
            ab === "aktuell" ? h("span", { class: "chip " + u.status }, STATUS[u.status] || u.status) : null,
            ab === "aktuell" && u.voll ? h("span", { class: "chip geschlossen" }, "Ausgebucht") : null,
            ab === "archiv" ? h("span", { class: "chip neutral" }, "Archiviert") : null,
            ab === "papierkorb" ? h("span", { class: "chip geschlossen" }, "Im Papierkorb") : null,
            ab === "aktuell" && u.unveroeffentlicht ? h("span", { class: "chip hinweis-chip" }, "Änderungen noch nicht veröffentlicht") : null,
            ab === "aktuell" && u.unveroeffentlicht ? h("button", { class: "chip-knopf", title: "Entwurf auf die veröffentlichte Fassung zurücksetzen",
              onclick: (e) => { e.stopPropagation(); this._verwerfen(u); } }, icon("mdi:restore"), "Veröffentlichte Fassung wiederherstellen") : null)),
        mehr),
      h("div", { class: "meta" }, ...meta),
      h("div", { class: "eintrag-k" }, ...knoepfe));
  }

  async _neu() {
    try {
      const r = await this._ruf("neu", { daten: { titel: "Neue Umfrage", danke: STANDARD_DANKE, datenschutz: STANDARD_DATENSCHUTZ, farbe: FARBEN[0], karten: [] } });
      this._ablage = "aktuell";
      this._editor(r.id, true);
    } catch (e) { this._fehler(e); }
  }
  async _status(u, status) {
    if (status === "geschlossen" && !(await this._frage("Umfrage schließen?", "Der Link nimmt danach keine Antworten mehr an. Du kannst sie später wieder öffnen.", "Schließen", false))) return;
    try { await this._ruf("status", { id: u.id, status }); this._toast(status === "aktiv" ? "Umfrage wieder geöffnet" : "Umfrage geschlossen"); this._liste(); } catch (e) { this._fehler(e); }
  }
  async _verwerfen(u) {
    if (!(await this._frage("Veröffentlichte Fassung wiederherstellen?",
      "Alle Änderungen seit dem letzten Veröffentlichen werden verworfen – der Entwurf ist danach wieder genau so wie die Umfrage, die gerade online ist. Link, Antworten und die öffentliche Seite bleiben unverändert.",
      "Wiederherstellen", false))) return;
    try {
      await this._ruf("verwerfen", { id: u.id });
      this._liste();
      this._toast("Veröffentlichte Fassung wiederhergestellt", false, { text: "Rückgängig", f: async () => {
        try { await this._ruf("verwerfen_rueckgaengig", { id: u.id }); this._toast("Änderungen sind wieder da"); this._liste(); } catch (e) { this._fehler(e); }
      } });
    } catch (e) { this._fehler(e); }
  }
  async _duplizieren(u) {
    try { await this._ruf("duplizieren", { id: u.id }); this._toast("Kopie erstellt – liegt als Entwurf unter „Aktuell“"); this._liste(); } catch (e) { this._fehler(e); }
  }
  async _archivieren(u) {
    const offen = u.status === "aktiv";
    if (!(await this._frage("Umfrage archivieren?",
      (offen ? "Die Umfrage wird dabei geschlossen und nimmt keine Antworten mehr an. " : "") + "Ergebnisse und Excel-Export bleiben im Archiv verfügbar. Du kannst sie jederzeit wiederherstellen.",
      "Archivieren", false))) return;
    try { await this._ruf("archivieren", { id: u.id }); this._toast("Ins Archiv gelegt"); this._liste(); } catch (e) { this._fehler(e); }
  }
  async _wiederherstellen(u) {
    const ausPk = u.ablage === "papierkorb";
    try {
      await this._ruf("wiederherstellen", { id: u.id });
      this._toast(ausPk ? "Wiederhergestellt" + (u.veroeffentlicht_am ? " – Umfrage ist geschlossen, bei Bedarf wieder öffnen" : "") : "Zurück unter „Aktuell“ – bei Bedarf wieder öffnen");
      this._liste();
    } catch (e) { this._fehler(e); }
  }
  async _ergebnisseLoeschen(u, danach) {
    if (!(await this._frage("Alle Ergebnisse in den Papierkorb?", `${u.antworten} ${u.antworten === 1 ? "Antwort wandert" : "Antworten wandern"} in den Papierkorb dieser Umfrage. Dort kannst du sie wiederherstellen oder endgültig löschen.`, "In den Papierkorb"))) return;
    try { await this._ruf("ergebnisse_loeschen", { id: u.id }); this._toast("Ergebnisse im Papierkorb"); danach(); } catch (e) { this._fehler(e); }
  }
  async _loeschen(u) {
    if (!(await this._frage("Umfrage in den Papierkorb?", `„${u.titel}“ wird offline genommen – der Link funktioniert dann nicht mehr. Bilder und ${u.antworten ? anzahlText(u.antworten) : "Antworten"} bleiben im Papierkorb erhalten, bis du sie dort endgültig löschst.`, "In den Papierkorb"))) return;
    try { await this._ruf("papierkorb", { id: u.id }); this._toast("Umfrage im Papierkorb"); this._liste(); } catch (e) { this._fehler(e); }
  }
  async _endgueltig(u) {
    if (!(await this._frage("Endgültig löschen?", `„${u.titel}“ wird mit allen Bildern${u.antworten + (u.antworten_papierkorb || 0) ? ` und ${anzahlText(u.antworten + (u.antworten_papierkorb || 0))}` : ""} unwiderruflich gelöscht. Das kann nicht rückgängig gemacht werden.`, "Endgültig löschen"))) return;
    try { await this._ruf("endgueltig_loeschen", { id: u.id }); this._toast("Endgültig gelöscht"); this._liste(); } catch (e) { this._fehler(e); }
  }
  async _papierkorbLeeren(n) {
    if (!(await this._frage("Papierkorb leeren?", `${n} ${n === 1 ? "Umfrage wird" : "Umfragen werden"} mit allen Bildern und Antworten unwiderruflich gelöscht.`, "Endgültig löschen"))) return;
    try { const r = await this._ruf("papierkorb_leeren"); this._toast(`${r.geloescht} endgültig gelöscht`); this._liste(); } catch (e) { this._fehler(e); }
  }

  /* ================================================================ */
  /* VORSCHAU                                                         */
  /* ================================================================ */
  async _vorlage() {
    if (!this._vorlageHtml) this._vorlageHtml = (await this._ruf("vorlage")).html;
    return this._vorlageHtml;
  }
  async _vorschauVon(id) {
    try { const r = await this._ruf("lesen", { id }); this._vorschau(r.umfrage.entwurf); } catch (e) { this._fehler(e); }
  }
  async _vorschau(d) {
    let html;
    try { html = await this._vorlage(); } catch (e) { return this._fehler(e); }
    const daten = Object.assign({}, d, { token: "vorschau", webhook: "", status: "aktiv", vorschau: true, sprache: this._config.sprache || (sprachCode(this._hass) === "de" ? "de" : "en") });
    const js = JSON.stringify(daten).replace(/<\//g, "<\\/").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    html = html.replace("/*UMFRAGE_DATEN*/null", js).replace("{{TITEL}}", esc(d.titel));
    // relative /local-Pfade im srcdoc-Rahmen auflösen
    html = html.replace("<head>", `<head><base href="${location.origin}/">`);
    const rahmen = h("iframe", { class: "vs-rahmen", sandbox: "allow-scripts allow-popups", title: "Vorschau" });
    rahmen.srcdoc = html;
    const groessen = [["Handy", "390px", "mdi:cellphone"], ["Tablet", "820px", "mdi:tablet"], ["Desktop", "100%", "mdi:monitor"]];
    const huelle = h("div", { class: "vs-huelle" }, rahmen);
    const setze = (w, knopf) => { huelle.style.maxWidth = w; leiste.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("an", b === knopf)); };
    const leiste = h("div", { class: "vs-leiste" },
      h("strong", null, "Vorschau"),
      h("div", { class: "seg" }, ...groessen.map(([n, w, i]) => h("button", { title: n, onclick: (e) => setze(w, e.currentTarget) }, icon(i), h("span", { class: "nur-breit" }, n)))),
      h("button", { class: "btn haupt", onclick: () => hg.remove() }, icon("mdi:close"), "Schließen"));
    const hg = h("div", { class: "vs-hg" }, leiste, huelle);
    this.shadowRoot.append(hg);
    setze(window.innerWidth < 700 ? "100%" : "820px", leiste.querySelectorAll(".seg button")[window.innerWidth < 700 ? 2 : 1]);
  }

  /* ================================================================ */
  /* EDITOR                                                           */
  /* ================================================================ */
  async _editor(id, neu = false) {
    this._ansicht = "editor";
    this._laden("Lade Umfrage …");
    try {
      const r = await this._ruf("lesen", { id });
      this._u = r.umfrage; this._info = r.info;
      this._d = kopie(r.umfrage.entwurf);
      this._dirty = false; this._speicherStatus = "gespeichert";
      // Verlauf dieser Bearbeitung: Stände als JSON; start = Stand beim Öffnen (für „Abbrechen“)
      const j = JSON.stringify(this._d);
      clearTimeout(this._verlaufT);
      this._verlauf = { zurueck: [], vor: [], stand: j, start: j };
      this._mehrOffen = false;
      this._editorZeichnen();
      if (neu) setTimeout(() => { const t = this._root.querySelector(".titel-eingabe"); if (t) { t.focus(); t.select(); } }, 50);
    } catch (e) { this._fehler(e); this._liste(); }
  }

  _geaendert() {
    // Verlauf: Änderungen, die schnell aufeinander folgen (Tippen), werden zu einem Schritt zusammengefasst
    clearTimeout(this._verlaufT);
    this._verlaufT = setTimeout(() => this._verlaufFesthalten(), 700);
    this._dirty = true; this._setzeSpeicherStatus("ungespeichert");
    clearTimeout(this._autoT);
    this._autoT = setTimeout(() => this._speichern(), 2500);
  }
  _setzeSpeicherStatus(s) {
    this._speicherStatus = s;
    if (this._statusEl) {
      this._statusEl.textContent = { gespeichert: "✓ Gespeichert", speichert: "Speichert …", ungespeichert: "Nicht gespeichert", fehler: "⚠ Speichern fehlgeschlagen" }[s];
      this._statusEl.className = "speicher " + s;
    }
  }
  async _speichern(still = false) {
    clearTimeout(this._autoT);
    if (!this._dirty) return true;
    if (this._speichertGerade) { await this._speichertGerade; return this._speichern(still); }
    const stand = kopie(this._d);
    this._setzeSpeicherStatus("speichert");
    let ok = false, konflikt = false;
    this._speichertGerade = (async () => {
      try {
        const r = await this._ruf("speichern", { id: this._u.id, daten: stand, basis: this._erzwingen || !this._info ? null : String(this._info.rev) });
        this._erzwingen = false;
        this._info = r.info;
        this._u.entwurf = r.entwurf;
        if (JSON.stringify(stand) === JSON.stringify(this._d)) { this._dirty = false; this._setzeSpeicherStatus("gespeichert"); }
        ok = true;
      } catch (e) {
        this._setzeSpeicherStatus("fehler");
        if (e.antwort && e.antwort.konflikt) konflikt = true;
        else if (!still) this._fehler(e);
      }
    })();
    await this._speichertGerade; this._speichertGerade = null;
    this._chipAktualisieren();
    if (konflikt && !this._konfliktOffen) {
      this._konfliktOffen = true;
      const w = await this._dialog({
        titel: "Umfrage wurde woanders geändert",
        text: "Diese Umfrage wurde inzwischen an anderer Stelle geändert – zum Beispiel auf einem anderen Gerät oder durch einen KI-Assistenten. Was soll gelten?",
        knoepfe: [{ text: "Andere Fassung laden", wert: "laden" }, { text: "Meine Fassung speichern", wert: "meins", haupt: true }],
      });
      this._konfliktOffen = false;
      if (w === "laden") { this._dirty = false; this._editor(this._u.id); return false; }
      if (w === "meins") { this._erzwingen = true; this._dirty = true; return this._speichern(still); }
    }
    return ok;
  }
  _verlaufFesthalten() {
    clearTimeout(this._verlaufT);
    const v = this._verlauf; if (!v || this._ansicht !== "editor") return;
    const jetzt = JSON.stringify(this._d);
    if (jetzt !== v.stand) {
      v.zurueck.push(v.stand); if (v.zurueck.length > 100) v.zurueck.shift();
      v.vor = []; v.stand = jetzt;
    }
    this._verlaufKnoepfe();
  }
  _verlaufKnoepfe() {
    const v = this._verlauf; if (!v || !this._undoBtn) return;
    this._undoBtn.disabled = !v.zurueck.length && JSON.stringify(this._d) === v.stand;
    this._redoBtn.disabled = !v.vor.length;
  }
  _verlaufSchritt(richtung) {
    this._verlaufFesthalten();
    const v = this._verlauf; if (!v) return;
    const von = richtung < 0 ? v.zurueck : v.vor, nach = richtung < 0 ? v.vor : v.zurueck;
    if (!von.length) return;
    nach.push(v.stand); v.stand = von.pop();
    this._standSetzen(v.stand);
    this._toast(richtung < 0 ? "Rückgängig gemacht" : "Wiederhergestellt");
  }
  // Editor mit einem früheren Stand neu zeichnen, Scrollposition behalten, dann speichern
  _standSetzen(json) {
    const y = window.scrollY;
    this._d = JSON.parse(json);
    this._editorZeichnen();
    window.scrollTo(0, y);
    this._dirty = true; this._setzeSpeicherStatus("ungespeichert");
    clearTimeout(this._autoT); this._autoT = setTimeout(() => this._speichern(), 800);
    this._verlaufKnoepfe();
  }
  async _abbrechen() {
    this._verlaufFesthalten();
    const v = this._verlauf;
    if (v && JSON.stringify(this._d) !== v.start) {
      if (!(await this._frage("Bearbeitung abbrechen?",
        "Alle Änderungen seit dem Öffnen des Editors werden verworfen. Die Umfrage bleibt so, wie sie vor dem Bearbeiten war.",
        "Änderungen verwerfen"))) return;
      this._d = JSON.parse(v.start);
      this._dirty = true;
      if (!(await this._speichern())) return;
      this._toast("Änderungen verworfen");
    } else if (this._dirty) await this._speichern();
    this._dirty = false; this._verlauf = null;
    this._liste();
  }
  _chipAktualisieren() {
    if (!this._chipEl || !this._info) return;
    const i = this._info;
    setze(this._chipEl, h("span", { class: "chip " + i.status }, STATUS[i.status]),
      ...(i.veroeffentlicht_am && (this._dirty || i.unveroeffentlicht) ? [h("span", { class: "chip hinweis-chip" }, "Änderungen noch nicht veröffentlicht")] : []));
    if (this._linkBtn) this._linkBtn.disabled = !i.veroeffentlicht_am;
    if (this._pubBtn) setze(this._pubBtn, ...this._veroeffentlichenKnopf());
  }
  async _zurueck() {
    if (this._dirty && !(await this._speichern())) {
      if (!(await this._frage("Nicht gespeichert", "Die letzten Änderungen konnten nicht gespeichert werden. Trotzdem zurück?", "Verwerfen"))) return;
    }
    this._dirty = false; this._verlauf = null;
    this._liste();
  }
  // Geschlossene, schon einmal veröffentlichte Umfrage: „Veröffentlichen“ öffnet sie gleich wieder
  _wiederOeffnen() { return !!(this._info && this._info.veroeffentlicht_am && this._info.status_gesetzt === "geschlossen"); }
  _veroeffentlichenKnopf() {
    return this._wiederOeffnen()
      ? [icon("mdi:publish"), icon("mdi:lock-open-outline"), "Veröffentlichen", h("span", { class: "nur-breit" }, " und wieder öffnen")]
      : [icon("mdi:publish"), "Veröffentlichen"];
  }
  async _veroeffentlichen() {
    const neu = !this._info.veroeffentlicht_am;
    const leer = !this._d.karten.some((k) => FRAGE_TYPEN.includes(k.typ));
    if (leer && !(await this._frage("Keine Fragen", "Die Umfrage enthält noch keine Frage. Trotzdem veröffentlichen?", "Veröffentlichen", false))) return;
    if (!neu && this._info.antworten && !(await this._frage("Änderungen veröffentlichen?", `Es gibt schon ${this._info.antworten} ${this._info.antworten === 1 ? "Antwort" : "Antworten"}. Bisherige Antworten bleiben erhalten – auch zu Fragen, die du entfernt hast.`, "Veröffentlichen", false))) return;
    if (this._symbolBereit) { try { await this._symbolBereit(); } catch (e) { /* Standard-Symbol greift */ } }
    if (!(await this._speichern())) return;
    const wieder = this._wiederOeffnen();
    try {
      const r = await this._ruf("veroeffentlichen", wieder ? { id: this._u.id, wieder_oeffnen: true } : { id: this._u.id });
      this._info = r.info; this._u.veroeffentlicht = kopie(this._d);
      this._chipAktualisieren();
      if (neu) this._linkZeigen(this._info); else this._toast(wieder ? "Veröffentlicht und wieder geöffnet" : "Veröffentlicht");
    } catch (e) { this._fehler(e); }
  }

  _editorZeichnen() {
    const d = this._d;
    this._statusEl = h("span", { class: "speicher" });
    this._chipEl = h("div", { class: "chips" });
    this._linkBtn = h("button", { class: "btn", onclick: () => this._linkZeigen(this._info) }, icon("mdi:link-variant"), h("span", { class: "nur-breit" }, "Link"));
    this._kartenEl = h("div", { class: "karten" });

    const kopf = h("div", { class: "kopf" },
      h("button", { class: "btn icon", title: "Zurück", "aria-label": "Zurück zur Liste", onclick: () => this._zurueck() }, icon("mdi:arrow-left")),
      h("div", { class: "kopf-titel" }, h("h1", null, "Umfrage bearbeiten"), this._chipEl),
      h("div", { class: "kopf-k" },
        this._linkBtn,
        h("button", { class: "btn", onclick: () => { this._speichern().then(() => this._ergebnisse(this._u.id)); } }, icon("mdi:chart-bar"), h("span", { class: "nur-breit" }, "Ergebnisse"))));

    const einstellungen = this._einstellungenKarte(d);
    this._kartenZeichnen();
    this._undoBtn = h("button", { class: "btn icon", title: "Rückgängig (Strg+Z)", "aria-label": "Rückgängig", onclick: () => this._verlaufSchritt(-1) }, icon("mdi:undo"));
    this._redoBtn = h("button", { class: "btn icon", title: "Wiederherstellen (Strg+Umschalt+Z)", "aria-label": "Wiederherstellen", onclick: () => this._verlaufSchritt(1) }, icon("mdi:redo"));
    const unten = h("div", { class: "aktionsleiste" },
      h("div", { class: "aktionsleiste-l" }, this._undoBtn, this._redoBtn, this._statusEl),
      h("div", { class: "aktionsleiste-k" },
        h("button", { class: "btn", title: "Bearbeitung abbrechen – Änderungen seit dem Öffnen verwerfen", onclick: () => this._abbrechen() }, icon("mdi:close"), h("span", { class: "nur-breit" }, "Abbrechen")),
        h("button", { class: "btn", title: "Vorschau", onclick: () => this._vorschau(this._d) }, icon("mdi:eye-outline"), h("span", { class: "nur-breit" }, "Vorschau")),
        this._pubBtn = h("button", { class: "btn haupt", onclick: () => this._veroeffentlichen() }, ...this._veroeffentlichenKnopf())));

    this._zeige(kopf, h("div", { class: "editor" }, einstellungen, this._kartenEl, this._hinzufuegenLeiste(this._d.karten.length)), unten);
    this._setzeSpeicherStatus(this._speicherStatus);
    this._chipAktualisieren();
    this._verlaufKnoepfe();
  }

  /* --------- Eingabehelfer --------- */
  _feld(label, el, hilfe) {
    // <label> nur um ein einzelnes Eingabefeld – sonst „klickt“ der Browser beim Antippen
    // von Beschriftung/Lücken auf den ersten Knopf darin (z. B. setzte das die Farbe zurück)
    const tag = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? "label" : "div";
    return h(tag, { class: "feld" }, h("span", { class: "feld-label" }, label), el, hilfe ? h("span", { class: "hilfe" }, hilfe) : null);
  }
  _text(obj, key, { mehrzeilig = false, placeholder = "", klasse = "", max = 5000, beiAenderung } = {}) {
    const e = h(mehrzeilig ? "textarea" : "input", { class: "eingabe " + klasse, placeholder, maxlength: max, value: obj[key] || "" });
    if (!mehrzeilig) e.type = "text";
    const anpassen = () => { if (mehrzeilig) { e.style.height = "auto"; e.style.height = Math.min(600, e.scrollHeight + 2) + "px"; } };
    e.addEventListener("input", () => { obj[key] = e.value; anpassen(); this._geaendert(); if (beiAenderung) beiAenderung(e.value); });
    if (mehrzeilig) requestAnimationFrame(anpassen);
    return e;
  }
  _schalter(obj, key, label, beiAenderung) {
    const cb = h("input", { type: "checkbox", checked: !!obj[key] });
    cb.addEventListener("change", () => { obj[key] = cb.checked; this._geaendert(); if (beiAenderung) beiAenderung(cb.checked); });
    return h("label", { class: "schalter" }, cb, h("span", { class: "schiene" }), h("span", null, label));
  }

  // leer = Wert, wenn das Feld leer ist (z. B. 0 = „unbegrenzt“); nullLeer = 0 als leeres Feld anzeigen
  _zahlFeld(obj, key, { placeholder = "", min = null, max = null, schritt = "1", klasse = "", leer = null, nullLeer = false } = {}) {
    const wert = obj[key] == null || (nullLeer && obj[key] === 0) ? "" : String(obj[key]);
    const e = h("input", { type: "number", class: "eingabe " + klasse, placeholder, inputmode: schritt === "1" ? "numeric" : "decimal", step: schritt,
      min: min == null ? null : String(min), max: max == null ? null : String(max), value: wert });
    e.addEventListener("input", () => {
      const v = e.value === "" ? null : Number(e.value);
      obj[key] = v == null || isNaN(v) ? leer : v;
      this._geaendert();
    });
    return e;
  }

  /* --- Push-Ziele: alle notify-Dienste und -Entitäten von Home Assistant (live vom Server) --- */
  async _zieleLaden() {
    try { this._ziele = (await this._ruf("ziele")).ziele || []; this._zieleGeladen = true; } catch (e) { /* ohne Liste bleiben nur bereits gewählte Ziele */ }
    if (this._benRefresh) this._benRefresh();
  }
  _zielName(id) { const z = (this._ziele || []).find((x) => x.id === id); return z ? z.name : id; }
  _person(z) {
    const st = this._hass && z.person && this._hass.states[z.person];
    return { id: z.id, name: z.name, bild: st && st.attributes.entity_picture ? st.attributes.entity_picture : "" };
  }
  _avatar(p) {
    return p.bild ? h("img", { class: "avatar", src: p.bild, alt: "" }) : h("span", { class: "avatar ersatz" }, p.name.charAt(0));
  }
  _benachrichtigungFeld(d) {
    if (!Array.isArray(d.benachrichtigung)) d.benachrichtigung = [];
    const knopf = h("button", { class: "btn ben-knopf", "aria-haspopup": "listbox" });
    const liste = h("div", { class: "ben-liste", role: "listbox", "aria-multiselectable": "true" });
    const box = h("div", { class: "ben" }, knopf, liste);
    const zu = () => { box.classList.remove("offen"); document.removeEventListener("click", aussen, true); };
    const aussen = (e) => { if (!e.composedPath().includes(box)) zu(); };
    // sichtbare Ziele (markierte oben, das sortiert der Server) und schon gewählte, auch ausgeblendete oder verschwundene
    const ziele = () => {
      const alle = (this._ziele || []).filter((z) => z.sichtbar || d.benachrichtigung.includes(z.id));
      for (const id of d.benachrichtigung) if (!alle.some((z) => z.id === id)) alle.push({ id, name: id, person: "", stern: false, fehlt: true });
      return alle;
    };
    const malen = () => {
      const alle = ziele();
      const gewaehlt = alle.filter((z) => d.benachrichtigung.includes(z.id));
      setze(knopf,
        gewaehlt.length ? h("span", { class: "avatare" }, ...gewaehlt.slice(0, 3).map((z) => this._avatar(this._person(z)))) : icon("mdi:bell-off-outline"),
        h("span", { class: "ben-text" }, gewaehlt.length ? gewaehlt.map((z) => z.name).join(" & ") : "Niemand"), icon("mdi:menu-down"));
      const zeile = (z) => {
        const an = d.benachrichtigung.includes(z.id);
        const stern = h("button", { class: "ben-stern" + (z.stern ? " an" : ""), title: z.stern ? "Stern entfernen" : "Mit Stern nach oben setzen", "aria-label": z.stern ? "Stern entfernen" : "Mit Stern markieren",
          onclick: async (e) => {
            e.stopPropagation();
            try { this._ziele = (await this._ruf("ziel_stern", { ziel: z.id, stern: !z.stern })).ziele || this._ziele; malen(); } catch (err) { this._fehler(err); }
          } }, icon(z.stern ? "mdi:star" : "mdi:star-outline"));
        return h("div", { class: "ben-opt" + (an ? " an" : ""), role: "option", tabindex: "0", "aria-selected": an ? "true" : "false",
          onkeydown: (ev) => { if (ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); ev.currentTarget.click(); } },
          onclick: () => { d.benachrichtigung = an ? d.benachrichtigung.filter((x) => x !== z.id) : [...d.benachrichtigung, z.id]; this._geaendert(); malen(); } },
          this._avatar(this._person(z)), h("span", { class: "ben-text" }, z.name, z.fehlt ? h("span", { class: "hilfe" }, " (nicht gefunden)") : null), stern, an ? icon("mdi:check") : h("span", { class: "ben-leer" }));
      };
      setze(liste,
        h("button", { class: "ben-opt" + (d.benachrichtigung.length ? "" : " an"), role: "option", "aria-selected": d.benachrichtigung.length ? "false" : "true",
          onclick: () => { d.benachrichtigung = []; this._geaendert(); malen(); zu(); } }, icon("mdi:bell-off-outline"), h("span", { class: "ben-text" }, "Niemand"), d.benachrichtigung.length ? null : icon("mdi:check")),
        ...alle.map(zeile),
        !alle.length && this._zieleGeladen ? h("div", { class: "hilfe ben-leer-hinweis" }, "Keine Benachrichtigungsdienste gefunden oder alle ausgeblendet (siehe Einstellungen).") : null);
    };
    this._benRefresh = malen;
    knopf.addEventListener("click", () => { if (box.classList.toggle("offen")) document.addEventListener("click", aussen, true); else zu(); });
    malen();
    this._zieleLaden();
    return h("div", { class: "pw-box" },
      h("span", { class: "feld-label" }, icon("mdi:bell-outline"), " Push-Nachricht bei neuer Antwort an"),
      box,
      h("span", { class: "hilfe" }, "Mehrere möglich. Gilt sofort, auch ohne erneutes Veröffentlichen. Welche Ziele hier erscheinen, stellst du in den Einstellungen ein."));
  }

  /* Symbol im Browser-Tab: Standard (Klemmbrett in Umfragefarbe), Emoji oder eigenes Bild.
     Emoji und eigenes Bild werden hier als 180-px-PNG erzeugt und hochgeladen; Standard erzeugt der Server. */
  _symbolFeld(d) {
    if (!["standard", "emoji", "bild"].includes(d.symbol_art)) d.symbol_art = "standard";
    if (d.symbol_flaeche == null) d.symbol_flaeche = true;
    const sigVon = () => ["emoji", d.symbol_emoji || "", d.symbol_flaeche ? 1 : 0, d.symbol_flaeche ? d.farbe : ""].join("|");
    const vsCanvas = h("canvas", { class: "symbol-vs", width: 96, height: 96 });
    const vsBild = h("img", { class: "symbol-vs", alt: "" });
    const tabIcon = h("canvas", { width: 32, height: 32 });
    const tabBild = h("img", { alt: "" });
    const tab = h("div", { class: "tab-vs" }, tabIcon, tabBild, h("span", null, d.titel || "Umfrage"));
    const status = h("span", { class: "hilfe" });
    const seg = h("div", { class: "seg" });
    const inhalt = h("div", { class: "symbol-optionen" });
    const malen = () => {
      const eigen = d.symbol_art === "bild" && d.symbol_eigen;
      vsCanvas.style.display = tabIcon.style.display = eigen ? "none" : "";
      vsBild.style.display = tabBild.style.display = eigen ? "" : "none";
      if (eigen) { vsBild.src = d.symbol_eigen; tabBild.src = d.symbol_eigen; }
      else {
        const o = { art: d.symbol_art === "emoji" && d.symbol_emoji ? "emoji" : "standard", farbe: d.farbe || FARBEN[0], emoji: d.symbol_emoji, flaeche: d.symbol_flaeche };
        symbolZeichnen(vsCanvas, o); symbolZeichnen(tabIcon, o);
      }
      tab.lastChild.textContent = d.titel || "Umfrage";
    };
    // Emoji-PNG nur neu erzeugen, wenn sich Emoji, Fläche oder (bei Fläche) die Farbe geändert hat
    let timer = null;
    const emojiPng = async () => {
      clearTimeout(timer); timer = null;
      if (d.symbol_art !== "emoji" || !d.symbol_emoji) return;
      const sig = sigVon();
      if (d.symbol_bild && d.symbol_sig === sig) return;
      const c = h("canvas", { width: 180, height: 180 });
      symbolZeichnen(c, { art: "emoji", farbe: d.farbe || FARBEN[0], emoji: d.symbol_emoji, flaeche: d.symbol_flaeche });
      const blob = await canvasPng(c);
      status.textContent = "Symbol wird gespeichert …";
      try {
        const url = await this._hochladen(new File([blob], "symbol.png", { type: "image/png" }), "bild", () => {});
        if (sigVon() === sig) { d.symbol_bild = url; d.symbol_sig = sig; this._geaendert(); }
        status.textContent = "";
      } catch (e) { status.textContent = ""; this._fehler(e); }
    };
    this._symbolBereit = () => (timer ? emojiPng() : Promise.resolve());
    const spaeter = () => { clearTimeout(timer); timer = setTimeout(emojiPng, 700); };
    const geaendert = () => { malen(); if (d.symbol_art === "emoji") spaeter(); };

    const zeichneInhalt = () => {
      seg.replaceChildren(...[["standard", "Standard"], ["emoji", "Emoji"], ["bild", "Eigenes Bild"]].map(([w, t]) =>
        h("button", { type: "button", class: d.symbol_art === w ? "an" : "", onclick: () => { d.symbol_art = w; this._geaendert(); zeichneInhalt(); geaendert(); } }, t)));
      if (d.symbol_art === "standard") {
        inhalt.replaceChildren(h("span", { class: "hilfe" }, "Klemmbrett in der Farbe der Umfrage."));
      } else if (d.symbol_art === "emoji") {
        const eing = h("input", { type: "text", class: "eingabe emoji-eingabe", maxlength: 16, placeholder: "Emoji", value: d.symbol_emoji || "", "aria-label": "Emoji" });
        eing.addEventListener("input", () => { d.symbol_emoji = eing.value.trim(); this._geaendert(); geaendert(); });
        const vorschlaege = h("div", { class: "emoji-wahl" }, ...SYMBOL_EMOJIS.map((e) =>
          h("button", { type: "button", title: e, onclick: () => { eing.value = e; d.symbol_emoji = e; this._geaendert(); geaendert(); } }, e)));
        inhalt.replaceChildren(h("div", { class: "reihe" }, eing, h("span", { class: "hilfe" }, "eintippen oder auswählen:")), vorschlaege,
          this._schalter(d, "symbol_flaeche", "Auf Fläche in der Umfragefarbe", () => geaendert()));
      } else {
        const datei = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
        const waehlen = h("button", { type: "button", class: "btn", onclick: () => datei.click() }, icon("mdi:image-plus"), d.symbol_eigen ? "Anderes Bild" : "Bild auswählen");
        datei.addEventListener("change", async () => {
          const f = datei.files && datei.files[0]; datei.value = "";
          if (!f) return;
          waehlen.disabled = true; status.textContent = "Bild wird zugeschnitten …";
          try {
            let bm;
            try { bm = await createImageBitmap(f, { imageOrientation: "from-image" }); }
            catch (e) { bm = await new Promise((ok, nein) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => nein(new Error("Bild kann nicht gelesen werden")); i.src = URL.createObjectURL(f); }); }
            const seite = Math.min(bm.width, bm.height);
            const c = h("canvas", { width: 180, height: 180 });
            c.getContext("2d").drawImage(bm, (bm.width - seite) / 2, (bm.height - seite) / 2, seite, seite, 0, 0, 180, 180);
            const blob = await canvasPng(c);
            status.textContent = "Wird hochgeladen …";
            d.symbol_eigen = await this._hochladen(new File([blob], "symbol.png", { type: "image/png" }), "bild", () => {});
            this._geaendert(); status.textContent = ""; zeichneInhalt(); geaendert();
          } catch (e) { status.textContent = ""; this._fehler(e); }
          waehlen.disabled = false;
        });
        inhalt.replaceChildren(h("div", { class: "reihe" }, waehlen, datei,
          d.symbol_eigen ? h("button", { type: "button", class: "btn flach gefahr-t", onclick: () => { d.symbol_eigen = ""; this._geaendert(); zeichneInhalt(); geaendert(); } }, icon("mdi:close"), "Entfernen") : null),
          h("span", { class: "hilfe" }, d.symbol_eigen ? "Wird quadratisch aus der Bildmitte zugeschnitten." : "Noch kein Bild – bis dahin gilt das Standard-Symbol. Das Bild wird quadratisch aus der Mitte zugeschnitten."));
      }
    };
    zeichneInhalt(); malen();
    if (d.symbol_art === "emoji") spaeter();   // z. B. nach Farbänderung durch einen Assistenten
    const feld = h("div", { class: "symbol-feld" },
      h("div", { class: "symbol-kopf" }, vsCanvas, vsBild, tab),
      seg, inhalt, status);
    return { feld, geaendert };
  }

  _einstellungenKarte(d) {
    // Farbwahl: Elemente nur einmal bauen und danach nur markieren – würde das Farbfeld
    // neu erzeugt, schließt bzw. verliert der Farbwähler auf manchen Geräten die Auswahl
    d.farbe = (/^#[0-9a-fA-F]{6}$/.test(d.farbe || "") ? d.farbe : FARBEN[0]).toUpperCase();
    const knoepfe = FARBEN.map((f) => h("button", { type: "button", class: "farbe", style: { background: f }, title: f, "aria-label": "Farbe " + f,
      onclick: () => { d.farbe = f; farbwahl.value = f.toLowerCase(); this._geaendert(); markieren(); this._akzent(); symbolGeaendert(); } }));
    const farbwahl = h("input", { type: "color", "aria-label": "Eigene Farbe wählen" });
    farbwahl.value = d.farbe.toLowerCase();
    const farbeNeu = () => { const v = String(farbwahl.value || "").toUpperCase(); if (!/^#[0-9A-F]{6}$/.test(v) || v === d.farbe) return; d.farbe = v; this._geaendert(); markieren(); this._akzent(); symbolGeaendert(); };
    farbwahl.addEventListener("input", farbeNeu);
    farbwahl.addEventListener("change", farbeNeu);
    const eigene = h("label", { class: "farbe eigene", title: "Eigene Farbe" }, icon("mdi:eyedropper-variant"), farbwahl);
    const markieren = () => {
      const eig = !FARBEN.includes(d.farbe);
      knoepfe.forEach((b, i) => b.classList.toggle("an", FARBEN[i] === d.farbe));
      eigene.classList.toggle("an", eig);
      eigene.style.background = eig ? d.farbe : "";
    };
    const farbe = h("div", { class: "farben" }, ...knoepfe, eigene);
    markieren();
    const { feld: symbolFeld, geaendert: symbolGeaendert } = this._symbolFeld(d);
    const frist = h("input", { type: "datetime-local", class: "eingabe", value: d.frist || "" });
    frist.addEventListener("change", () => { d.frist = frist.value ? frist.value.slice(0, 16) : ""; this._geaendert(); });
    const kopfbild = h("div");
    const kopfbildMalen = () => kopfbild.replaceChildren(this._medienFeld(d.kopfbild, "bild", (url) => { d.kopfbild = url; this._geaendert(); kopfbildMalen(); }, "Kopfbild (Breitformat, z. B. 4:1)"));
    kopfbildMalen();
    const offen = h("details", { class: "mehr-einst", open: !!this._mehrOffen, ontoggle: (e) => { this._mehrOffen = e.currentTarget.open; } },
      h("summary", null, "Weitere Einstellungen: Kopfbild, Farbe, Frist, Plätze, Teilnahme, Dankestext, Datenschutz"),
      h("div", { class: "felder" },
        kopfbild,
        this._feld("Platzbegrenzung", h("div", { class: "reihe" },
          this._zahlFeld(d, "max_antworten", { placeholder: "unbegrenzt", min: 0, klasse: "kurz-zahl", leer: 0, nullLeer: true }), h("span", { class: "hilfe" }, "Antworten insgesamt")),
          "Ist die Zahl erreicht, nimmt die Umfrage automatisch keine Antworten mehr an („Alle Plätze sind vergeben“). Antworten im Papierkorb zählen nicht."),
        this._schalter(d, "plaetze_anzeigen", "Freie Plätze auf der Umfrage anzeigen („Noch 5 von 20 Plätzen frei“)"),
        this._schalter(d, "einmal", "Nur eine Teilnahme pro Gerät"),
        h("span", { class: "hilfe", style: { marginTop: "-10px" } }, "Wer schon teilgenommen hat, sieht sonst nur einen Hinweis und kann trotzdem noch einmal antworten (z. B. für ein weiteres Kind). Die Sperre gilt pro Browser – wer will, kann sie umgehen."),
        this._feld("Farbe", farbe),
        this._feld("Symbol im Browser-Tab", symbolFeld, "Erscheint im Browser-Tab, bei Lesezeichen und auf dem Handy-Startbildschirm. Beim Teilen per WhatsApp & Co. wird das Kopfbild gezeigt – ohne Kopfbild dieses Symbol."),
        this._feld("Rückmeldefrist", h("div", { class: "reihe" }, frist, h("button", { class: "btn", onclick: () => { frist.value = ""; d.frist = ""; this._geaendert(); } }, "Keine")), "Danach nimmt der Link automatisch keine Antworten mehr an."),
        this._feld("Text nach dem Absenden", this._text(d, "danke", { mehrzeilig: true, placeholder: STANDARD_DANKE, max: 2000 })),
        this._feld("Datenschutzhinweis (aufklappbar unter der Umfrage)", this._text(d, "datenschutz", { mehrzeilig: true, max: 3000 }), "Leer lassen, um keinen Hinweis anzuzeigen.")));
    if (d.passwort == null) d.passwort = "";
    const pwWarnEl = h("span", { class: "hilfe warn-klein" });
    const pwWarn = () => { const l = (d.passwort || "").trim().length; pwWarnEl.textContent = l && l < 6 ? "⚠ Kurze Passwörter lassen sich leichter erraten – besser mindestens 6 Zeichen (z. B. „Zufällig“)." : ""; };
    const pwFeld = this._text(d, "passwort", { placeholder: "kein Passwort – Umfrage für alle offen", klasse: "pw-eingabe", max: 100 });
    pwFeld.setAttribute("autocomplete", "off"); pwFeld.setAttribute("autocapitalize", "off"); pwFeld.setAttribute("spellcheck", "false");
    const pwBox = h("div", { class: "pw-box" },
      h("span", { class: "feld-label" }, icon("mdi:lock-outline"), " Passwortschutz"),
      h("div", { class: "reihe" }, pwFeld,
        h("button", { class: "btn", title: "Zufälliges Passwort", onclick: () => { const z = "abcdefghkmnpqrstuvwxyz23456789"; let p = ""; const r = crypto.getRandomValues(new Uint8Array(8)); for (const x of r) p += z[x % z.length]; pwFeld.value = p; d.passwort = p; this._geaendert(); pwWarn(); } }, icon("mdi:dice-5-outline"), h("span", { class: "nur-breit" }, "Zufällig")),
        h("button", { class: "btn", title: "Passwort entfernen", onclick: () => { pwFeld.value = ""; d.passwort = ""; this._geaendert(); pwWarn(); } }, icon("mdi:lock-open-variant-outline"), h("span", { class: "nur-breit" }, "Ohne"))),
      h("span", { class: "hilfe" }, "Wer den Link öffnet, muss zuerst dieses Passwort eingeben. Ohne Passwort sieht niemand die Fragen. Änderungen gelten nach dem Veröffentlichen."),
      pwWarnEl);
    pwFeld.addEventListener("input", () => pwWarn());
    pwWarn();
    this._akzentEl = h("div", { class: "karte-e titelkarte-e" },
      this._text(d, "titel", { placeholder: "Titel der Umfrage", klasse: "titel-eingabe", max: 200 }),
      this._text(d, "beschreibung", { mehrzeilig: true, placeholder: "Beschreibung (optional) – **fett**, Links werden erkannt" }),
      pwBox,
      this._benachrichtigungFeld(d),
      offen);
    this._akzent();
    return this._akzentEl;
  }
  _akzent() { const f = this._d.farbe || FARBEN[0]; this._root.style.setProperty("--akzent", f); this._root.style.setProperty("--auf-akzent", aufFarbe(f)); }

  _hinzufuegenLeiste(index) {
    const offen = h("div", { class: "typen" });
    const knopf = h("button", { class: "btn hinzu", onclick: () => {
      const auf = !offen.classList.contains("an");
      this._root.querySelectorAll(".typen.an").forEach((x) => x.classList.remove("an"));
      offen.classList.toggle("an", auf);
    } }, icon("mdi:plus"), "Karte hinzufügen");
    offen.append(...Object.entries(TYPEN).map(([typ, t]) => h("button", { class: "typ", onclick: () => this._karteNeu(typ, index) }, icon(t.icon), h("span", null, t.name))));
    return h("div", { class: "hinzu-leiste" }, knopf, offen);
  }

  _karteNeu(typ, index) {
    const k = { id: neueId(), typ, titel: "", text: "" };
    if (FRAGE_TYPEN.includes(typ)) k.pflicht = false;
    if (typ === "auswahl") Object.assign(k, { mehrfach: false, sonstiges: false, optionen: [{ id: neueId(), text: "Option 1" }] });
    if (typ === "skala") Object.assign(k, { von: 1, bis: 10, links: "", rechts: "" });
    if (typ === "video") Object.assign(k, { quelle: "upload", url: "" });
    if (typ === "bild") k.url = "";
    if (typ === "auswahl") k.kontingent = false;
    if (typ === "raster") Object.assign(k, { zeilen: [{ id: neueId(), text: "" }, { id: neueId(), text: "" }],
      spalten: ["sehr gut", "gut", "geht so", "schlecht"].map((t) => ({ id: neueId(), text: t })) });
    if (typ === "datum") k.art = "datum";
    if (typ === "zahl") Object.assign(k, { min: null, max: null, ganz: true, einheit: "" });
    this._d.karten.splice(index, 0, k);
    this._geaendert();
    this._kartenZeichnen();
    this._root.querySelectorAll(".typen.an").forEach((x) => x.classList.remove("an"));
    const el = this._kartenEl.querySelector(`[data-id="${k.id}"]`);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); const f = el.querySelector(".eingabe"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 300); }
  }

  _hatAntworten(kid, oid) {
    if (!this._info || !this._info.antworten || !this._u.veroeffentlicht) return false;
    const k = (this._u.veroeffentlicht.karten || []).find((x) => x.id === kid);
    if (!k) return false;
    return oid ? (k.optionen || []).some((o) => o.id === oid) : FRAGE_TYPEN.includes(k.typ);
  }

  _kartenZeichnen() {
    const ks = this._d.karten;
    const teile = [];
    ks.forEach((k, i) => {
      teile.push(this._karteEditor(k, i));
      if (i < ks.length - 1) teile.push(this._hinzufuegenLeiste(i + 1));
    });
    if (!ks.length) teile.push(h("div", { class: "leer klein" }, "Noch keine Karten. Füge unten Überschriften, Bilder oder Fragen hinzu."));
    this._kartenEl.replaceChildren(...teile);
    const unten = this._root.querySelector(".editor > .hinzu-leiste");
    if (unten) unten.replaceWith(this._hinzufuegenLeiste(ks.length));
  }

  async _karteAktion(aktion, i) {
    const ks = this._d.karten, k = ks[i];
    if (aktion === "hoch" && i > 0) [ks[i - 1], ks[i]] = [ks[i], ks[i - 1]];
    else if (aktion === "runter" && i < ks.length - 1) [ks[i + 1], ks[i]] = [ks[i], ks[i + 1]];
    else if (aktion === "kopie") {
      const n = kopie(k); n.id = neueId();
      for (const feld of ["optionen", "zeilen", "spalten"]) if (n[feld]) n[feld].forEach((o) => (o.id = neueId()));
      ks.splice(i + 1, 0, n);
    } else if (aktion === "weg") {
      const warn = this._hatAntworten(k.id)
        ? "Auf diese Frage wurde schon geantwortet. Die bisherigen Antworten bleiben gespeichert und erscheinen in der Auswertung als „(entfernt)“."
        : "Die Karte wird aus der Umfrage entfernt.";
      if (!(await this._frage("Karte löschen?", warn))) return;
      ks.splice(i, 1);
    } else return;
    this._geaendert();
    this._kartenZeichnen();
    if (aktion === "weg") return;
    const ziel = aktion === "kopie" ? ks[i + 1] : k;
    const el = this._kartenEl.querySelector(`[data-id="${ziel.id}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  _karteEditor(k, i) {
    const t = TYPEN[k.typ];
    const ks = this._d.karten;
    const knopf = (ic, titel, aktion, aus) => h("button", { class: "btn icon klein", title: titel, "aria-label": titel, disabled: aus, onclick: () => this._karteAktion(aktion, i) }, icon(ic));
    const kopf = h("div", { class: "karte-kopf" },
      h("span", { class: "typ-label" }, icon(t.icon), t.name),
      h("div", { class: "karte-k" },
        knopf("mdi:arrow-up", "Nach oben", "hoch", i === 0),
        knopf("mdi:arrow-down", "Nach unten", "runter", i === ks.length - 1),
        knopf("mdi:content-copy", "Duplizieren", "kopie"),
        knopf("mdi:delete-outline", "Löschen", "weg")));
    const rumpf = h("div", { class: "karte-rumpf" });
    const fuss = h("div", { class: "karte-fuss" });

    if (k.typ === "seite") {
      rumpf.append(h("div", { class: "seiten-trenner" }, h("span", null, "Hier beginnt eine neue Seite")),
        this._text(k, "titel", { placeholder: "Überschrift der neuen Seite (optional)", klasse: "fett", max: 500 }),
        this._text(k, "text", { mehrzeilig: true, placeholder: "Text (optional)" }),
        h("span", { class: "hilfe" }, "Teilnehmer blättern mit „Weiter“ zur nächsten Seite. Pflichtfragen werden pro Seite geprüft."));
    } else if (k.typ === "text") {
      rumpf.append(this._text(k, "titel", { placeholder: "Überschrift (optional, z. B. „Fragen zum Essen 🍝“)", klasse: "fett", max: 500 }),
        this._text(k, "text", { mehrzeilig: true, placeholder: "Text (optional) – **fett**, Links werden erkannt" }));
    } else if (k.typ === "bild") {
      const m = h("div");
      const malen = () => setze(m, this._medienFeld(k.url, "bild", (url) => { k.url = url; this._geaendert(); malen(); }));
      malen();
      rumpf.append(this._text(k, "titel", { placeholder: "Titel über dem Bild (optional)", max: 500 }), m,
        this._text(k, "text", { mehrzeilig: true, placeholder: "Bildunterschrift (optional)" }));
    } else if (k.typ === "video") {
      const m = h("div");
      const malen = () => {
        const art = h("div", { class: "seg" },
          ...[["upload", "Hochladen", "mdi:upload"], ["youtube", "YouTube-Link", "mdi:youtube"]].map(([q, n, ic]) =>
            h("button", { class: k.quelle === q ? "an" : "", onclick: () => { if (k.quelle !== q) { k.quelle = q; k.url = ""; this._geaendert(); malen(); } } }, icon(ic), n)));
        const feld = k.quelle === "youtube"
          ? this._text(k, "url", { placeholder: "https://youtu.be/… oder https://www.youtube.com/watch?v=…", max: 300 })
          : this._medienFeld(k.url, "video", (url) => { k.url = url; this._geaendert(); malen(); });
        setze(m, art, feld,
          k.quelle === "youtube" ? h("span", { class: "hilfe" }, "Tipp: Video bei YouTube als „Nicht gelistet“ hochladen. Eingebunden wird ohne Cookies (youtube-nocookie).")
            : h("span", { class: "hilfe" }, "MP4 (H.264), max. 100 MB. Jedes Abspielen läuft über deinen Internet-Upload zu Hause. ",
                "iPhone-Videos (.mov/HEVC) spielen nicht in jedem Browser – vorher umwandeln, z. B. mit ",
                h("a", { href: VIDEO_KONVERTER, target: "_blank", rel: "noopener" }, "CloudConvert (MOV → MP4)"),
                ", oder am iPhone unter Einstellungen › Kamera › Formate „Maximale Kompatibilität“ wählen."));
      };
      malen();
      rumpf.append(this._text(k, "titel", { placeholder: "Titel über dem Video (optional)", max: 500 }), m,
        this._text(k, "text", { mehrzeilig: true, placeholder: "Beschreibung unter dem Video (optional)" }));
    } else {
      rumpf.append(
        this._text(k, "titel", { placeholder: "Frage", klasse: "fett", max: 500 }),
        this._text(k, "text", { mehrzeilig: true, placeholder: "Erläuterung (optional)" }));
      if (k.typ === "kurztext") rumpf.append(h("div", { class: "muster" }, "Kurze Antwort (eine Zeile)"));
      if (k.typ === "langtext") rumpf.append(h("div", { class: "muster gross" }, "Lange Antwort (mehrere Zeilen)"));
      if (k.typ === "sterne") rumpf.append(h("div", { class: "muster sterne" }, "★★★★★"));
      if (k.typ === "auswahl") rumpf.append(this._eintraegeEditor(k, "optionen", { platzhalter: "Option", mitSonst: true, mitMax: !!k.kontingent }));
      if (k.typ === "skala") rumpf.append(this._skalaEditor(k));
      if (k.typ === "datum") {
        const sel = h("select", { class: "eingabe klein" }, ...Object.entries(DATUM_ARTEN).map(([w, n]) => h("option", { value: w }, n)));
        sel.value = k.art || "datum";
        sel.addEventListener("change", () => { k.art = sel.value; this._geaendert(); });
        rumpf.append(this._feld("Abfragen", sel));
      }
      if (k.typ === "zahl") {
        rumpf.append(h("div", { class: "reihe zwei" },
          this._feld("Mindestens", this._zahlFeld(k, "min", { placeholder: "beliebig", schritt: "any" })),
          this._feld("Höchstens", this._zahlFeld(k, "max", { placeholder: "beliebig", schritt: "any" })),
          this._feld("Einheit", this._text(k, "einheit", { placeholder: "z. B. Personen, €", max: 20 }))));
      }
      if (k.typ === "raster") {
        rumpf.append(h("div", { class: "raster-e" },
          this._feld("Zeilen (je Zeile eine Antwort)", this._eintraegeEditor(k, "zeilen", { platzhalter: "Zeile", symbol: "zeile" })),
          this._feld("Spalten (Antwortmöglichkeiten)", this._eintraegeEditor(k, "spalten", { platzhalter: "Spalte", symbol: "spalte" }))));
      }
      if (k.typ === "auswahl") {
        const optEl = () => this._kartenEl.querySelector(`[data-id="${k.id}"] .optionen-e`);
        fuss.append(
          this._schalter(k, "mehrfach", "Mehrfachauswahl", () => { const o = optEl(); if (o) o.classList.toggle("mehrfach", k.mehrfach); }),
          this._schalter(k, "sonstiges", "„Sonstiges“ mit Freitext", () => { const o = optEl(); if (o) o.classList.toggle("mit-sonst", k.sonstiges); }),
          this._schalter(k, "kontingent", "Plätze je Option begrenzen", () => this._kartenZeichnen()));
      }
      if (k.typ === "zahl") fuss.append(this._schalter(k, "ganz", "Nur ganze Zahlen"));
      fuss.append(this._schalter(k, "pflicht", k.typ === "raster" ? "Pflichtfrage (alle Zeilen)" : "Pflichtfrage"));
    }
    const bed = this._bedingungEditor(k, i);
    return h("div", { class: "karte-e" + (k.typ === "seite" ? " seite-e" : ""), "data-id": k.id }, kopf, rumpf, bed, fuss.childNodes.length ? fuss : null);
  }

  /* --- „Nur anzeigen, wenn …“ --- */
  _bedingungEditor(k, i) {
    const quellen = this._d.karten.slice(0, i).filter((x) => x.typ === "auswahl");
    const b = k.bedingung;
    if (!quellen.length && !b) return null;
    const box = h("div", { class: "bed" + (b ? " an" : "") });
    const malen = () => {
      const b = k.bedingung;
      if (!b) {
        setze(box, h("button", { class: "btn flach", onclick: () => {
          const q = quellen[quellen.length - 1];
          k.bedingung = { frage: q.id, optionen: q.optionen.length ? [q.optionen[0].id] : [] }; this._geaendert(); box.classList.add("an"); malen();
        } }, icon("mdi:call-split"), "Nur anzeigen, wenn …"));
        return;
      }
      const quelle = quellen.find((q) => q.id === b.frage);
      const sel = h("select", { class: "eingabe klein" }, ...quellen.map((q) => h("option", { value: q.id }, (q.titel || "Auswahlfrage ohne Titel").slice(0, 60))));
      if (quelle) sel.value = quelle.id;
      sel.addEventListener("change", () => { const q = quellen.find((x) => x.id === sel.value); k.bedingung = { frage: q.id, optionen: [] }; this._geaendert(); malen(); });
      const opts = quelle ? [...quelle.optionen, ...(quelle.sonstiges ? [{ id: "_s", text: "Sonstiges" }] : [])] : [];
      setze(box,
        h("div", { class: "bed-kopf" }, icon("mdi:call-split"), h("strong", null, "Nur anzeigen, wenn"),
          h("button", { class: "btn icon klein", title: "Bedingung entfernen", "aria-label": "Bedingung entfernen", onclick: () => { delete k.bedingung; this._geaendert(); box.classList.remove("an"); malen(); } }, icon("mdi:close"))),
        !quelle ? h("p", { class: "warn-text" }, "Die gewählte Frage steht nicht mehr vor dieser Karte – die Bedingung ist unwirksam. Bitte neu wählen.") : null,
        h("div", { class: "reihe" }, sel, h("span", null, "eine dieser Antworten hat:")),
        h("div", { class: "bed-opts" }, ...opts.map((o) => {
          const cb = h("input", { type: "checkbox", checked: b.optionen.includes(o.id) });
          cb.addEventListener("change", () => { b.optionen = cb.checked ? [...new Set([...b.optionen, o.id])] : b.optionen.filter((x) => x !== o.id); this._geaendert(); warn(); });
          return h("label", { class: "bed-opt" }, cb, h("span", null, o.text || "(leer)"));
        })),
        warnEl);
      warn();
    };
    const warnEl = h("span", { class: "hilfe warn-klein" });
    const warn = () => { warnEl.textContent = k.bedingung && !k.bedingung.optionen.length ? "⚠ Mindestens eine Antwort ankreuzen, sonst gilt die Bedingung nicht." : ""; };
    malen();
    return box;
  }

  _eintraegeEditor(k, feld, { platzhalter = "Option", mitSonst = false, mitMax = false, symbol = "" } = {}) {
    if (!Array.isArray(k[feld])) k[feld] = [];
    const box = h("div", { class: (feld === "optionen" ? "optionen-e" : "liste-e") + (k.mehrfach ? " mehrfach" : "") + (k.sonstiges && mitSonst ? " mit-sonst" : "") + (symbol ? " sym-" + symbol : "") });
    const liste = k[feld];
    const malen = (fokus) => {
      let fokusEl = null;
      const zeilen = liste.map((o, j) => {
        const inp = this._text(o, "text", { placeholder: platzhalter + " " + (j + 1), max: 500 });
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); neu(j + 1); }
          if (e.key === "Backspace" && !inp.value && liste.length > 1) { e.preventDefault(); weg(j, true); }
        });
        if (fokus === o.id) fokusEl = inp;
        return h("div", { class: "opt-e" },
          h("span", { class: "opt-symbol" }),
          inp,
          mitMax ? h("label", { class: "max-feld", title: "Plätze für diese Option (leer = unbegrenzt)" }, this._zahlFeld(o, "max", { placeholder: "∞", min: 0, klasse: "mini-zahl", leer: 0, nullLeer: true }), h("span", null, "Plätze")) : null,
          h("button", { class: "btn icon klein", title: "Nach oben", "aria-label": platzhalter + " nach oben", disabled: j === 0, onclick: () => { [liste[j - 1], liste[j]] = [liste[j], liste[j - 1]]; this._geaendert(); malen(); } }, icon("mdi:chevron-up")),
          h("button", { class: "btn icon klein", title: "Entfernen", "aria-label": platzhalter + " entfernen", disabled: liste.length < 2, onclick: () => weg(j) }, icon("mdi:close")));
      });
      setze(box, ...zeilen,
        mitSonst ? h("div", { class: "opt-e sonst-muster" }, h("span", { class: "opt-symbol" }), h("span", { class: "muster-text" }, "Sonstiges: ______")) : null,
        h("button", { class: "btn flach", onclick: () => neu(liste.length) }, icon("mdi:plus"), platzhalter + " hinzufügen"),
        mitMax ? h("span", { class: "hilfe" }, "Ist eine Option voll, ist sie auf der Umfrage ausgegraut („ausgebucht“). Leer = unbegrenzt.") : null);
      if (fokusEl) fokusEl.focus();
    };
    const neu = (pos) => { const o = { id: neueId(), text: "" }; liste.splice(pos, 0, o); this._geaendert(); malen(o.id); };
    const weg = async (j, still) => {
      const o = liste[j];
      if (feld === "optionen" && this._hatAntworten(k.id, o.id) && !(await this._frage("Option entfernen?", "Diese Option wurde vielleicht schon gewählt. Bisherige Antworten bleiben erhalten und erscheinen als „(entfernt)“.", "Entfernen"))) return;
      liste.splice(j, 1); this._geaendert();
      malen(still ? liste[Math.max(0, j - 1)].id : null);
    };
    malen();
    return box;
  }

  _skalaEditor(k) {
    const sel = (key, werte) => {
      const s = h("select", { class: "eingabe klein" }, ...werte.map((w) => h("option", { value: w }, String(w))));
      s.value = String(k[key]);
      s.addEventListener("change", () => { k[key] = Number(s.value); if (k.bis <= k.von) k.bis = k.von + 1; this._geaendert(); vorschau(); });
      return s;
    };
    const muster = h("div", { class: "skala-muster" });
    const vorschau = () => {
      const zahlen = []; for (let w = k.von; w <= k.bis; w++) zahlen.push(h("span", null, String(w)));
      muster.replaceChildren(...zahlen);
    };
    vorschau();
    return h("div", { class: "skala-e" },
      h("div", { class: "reihe" }, sel("von", [0, 1]), h("span", null, "bis"), sel("bis", [2, 3, 4, 5, 6, 7, 8, 9, 10])),
      muster,
      h("div", { class: "reihe zwei" },
        this._feld("Beschriftung links", this._text(k, "links", { placeholder: "z. B. Sehr schlecht", max: 100 })),
        this._feld("Beschriftung rechts", this._text(k, "rechts", { placeholder: "z. B. Sehr gut", max: 100 }))));
  }

  /* --------- Medien hochladen --------- */
  _medienFeld(url, art, setze, label) {
    const eingabe = h("input", { type: "file", accept: art === "bild" ? "image/*" : "video/mp4,video/webm,video/quicktime,video/*", style: { display: "none" } });
    const fortschritt = h("div", { class: "fortschritt" }, h("div"));
    const status = h("span", { class: "hilfe" });
    eingabe.addEventListener("change", async () => {
      const datei = eingabe.files && eingabe.files[0];
      eingabe.value = "";
      if (!datei) return;
      fortschritt.classList.add("an"); waehlen.disabled = true;
      try {
        const neu = await this._hochladen(datei, art, (p, txt) => { fortschritt.firstChild.style.width = Math.round(p * 100) + "%"; status.textContent = txt; });
        setze(neu);
        await this._speichern(true);
        this._toast(art === "bild" ? "Bild hochgeladen" : "Video hochgeladen");
        if (this._videoHinweis) {
          this._videoHinweis = false;
          this._dialog({ titel: "Hinweis zum Video",
            inhalt: h("div", null,
              h("p", null, "Das Video ist im iPhone-Format (MOV, meist HEVC). Das spielt nicht in jedem Browser – vor allem unter Android und Windows bleibt es oft schwarz."),
              h("p", null, "Am sichersten: das Video in MP4 umwandeln und das MP4 hier hochladen, zum Beispiel kostenlos mit ",
                h("a", { href: VIDEO_KONVERTER, target: "_blank", rel: "noopener" }, "CloudConvert (MOV → MP4)"), "."),
              h("p", null, "Für künftige Aufnahmen: iPhone › Einstellungen › Kamera › Formate › „Maximale Kompatibilität“.")),
            knoepfe: [{ text: "Verstanden", wert: true, haupt: true }] });
        }
      } catch (e) { this._fehler(e); fortschritt.classList.remove("an"); status.textContent = ""; waehlen.disabled = false; }
    });
    const waehlen = h("button", { class: "btn", onclick: () => eingabe.click() }, icon(art === "bild" ? "mdi:image-plus" : "mdi:video-plus"), url ? (art === "bild" ? "Anderes Bild" : "Anderes Video") : (art === "bild" ? "Bild auswählen" : "Video auswählen"));
    const vorschau = url ? (art === "bild" ? h("img", { class: "medien-vs", src: url, alt: "" }) : h("video", { class: "medien-vs", src: url, controls: true, preload: "metadata", playsinline: true })) : null;
    return h("div", { class: "medien" + (url ? "" : " leer-m") },
      label ? h("span", { class: "feld-label" }, label) : null,
      vorschau,
      h("div", { class: "reihe" }, waehlen, url ? h("button", { class: "btn flach gefahr-t", onclick: () => setze("") }, icon("mdi:close"), "Entfernen") : null, eingabe),
      fortschritt, status);
  }

  async _bildVerkleinern(datei) {
    if (/gif$/i.test(datei.type)) return { blob: datei, endung: "gif" };
    const MAX = 1600;
    let bitmap;
    try { bitmap = await createImageBitmap(datei, { imageOrientation: "from-image" }); }
    catch (e) {
      bitmap = await new Promise((ok, nein) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => nein(new Error("Bild kann nicht gelesen werden")); i.src = URL.createObjectURL(datei); });
    }
    const w = bitmap.width, hh = bitmap.height, f = Math.min(1, MAX / Math.max(w, hh));
    const istPng = /png$/i.test(datei.type);
    if (f === 1 && datei.size < 1.5e6 && /(jpe?g|png|webp)$/i.test(datei.type)) {
      return { blob: datei, endung: datei.type.split("/")[1].replace("jpeg", "jpg") };
    }
    const c = document.createElement("canvas"); c.width = Math.round(w * f); c.height = Math.round(hh * f);
    const ctx = c.getContext("2d");
    if (!istPng) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    const typ = istPng ? "image/png" : "image/jpeg";
    const blob = await new Promise((ok) => c.toBlob(ok, typ, 0.85));
    return { blob, endung: istPng ? "png" : "jpg" };
  }

  async _hochladen(datei, art, fortschritt) {
    let blob = datei, endung = (datei.name.split(".").pop() || "").toLowerCase();
    if (art === "bild") {
      fortschritt(0.02, "Bild wird verkleinert …");
      ({ blob, endung } = await this._bildVerkleinern(datei));
    } else {
      if (!["mp4", "webm", "mov", "m4v"].includes(endung)) endung = /webm/.test(datei.type) ? "webm" : /quicktime/.test(datei.type) ? "mov" : "mp4";
      if (datei.size > 100 * 1024 * 1024) throw new Error("Video ist größer als 100 MB");
      if (endung === "mov" || /hevc|quicktime/i.test(datei.type)) this._videoHinweis = true;
    }
    const TEIL = 768 * 1024;
    const teile = Math.max(1, Math.ceil(blob.size / TEIL));
    const uploadId = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    const mb = (x) => (x / 1048576).toFixed(1).replace(".", ",") + " MB";
    let ergebnis;
    for (let t = 0; t < teile; t++) {
      const stueck = blob.slice(t * TEIL, (t + 1) * TEIL);
      const b64 = await new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = nein; r.readAsDataURL(stueck); });
      ergebnis = (await this._hass.callWS({
        type: "survey_builder/call", aktion: "hochladen", umfrage_id: this._u.id, upload_id: uploadId, endung, teil: t, letzter: t === teile - 1, daten_b64: b64,
      })) || {};
      if (!ergebnis.erfolg) throw new Error(ergebnis.fehler || "Hochladen fehlgeschlagen");
      fortschritt((t + 1) / teile, teile > 1 ? `${mb(Math.min(blob.size, (t + 1) * TEIL))} von ${mb(blob.size)}` : "Wird gespeichert …");
    }
    return ergebnis.url;
  }

  /* ================================================================ */
  /* ERGEBNISSE                                                       */
  /* ================================================================ */
  async _ergebnisse(id, tab = "auswertung") {
    this._ansicht = "ergebnisse"; this._geladenUm = Date.now();
    this._root.style.removeProperty("--akzent"); this._root.style.removeProperty("--auf-akzent");
    this._dirty = false;
    this._laden("Lade Ergebnisse …");
    let r;
    try { r = await this._ruf("ergebnisse", { id }); } catch (e) { this._fehler(e); return this._liste(); }
    this._erg = r;
    const def = r.definition || { karten: [] };
    const antworten = r.antworten || [];
    const pk = r.papierkorb || [];
    const spalten = fragenSpalten(def, r.archiv, antworten);
    const spaltenPk = fragenSpalten(def, r.archiv, pk);
    const info = r.info;
    const ab = info.ablage || "aktuell";
    if (tab === "papierkorb" && !pk.length) tab = "einzeln";

    const tabs = h("div", { class: "seg tabs" });
    const inhalt = h("div", { class: "erg-inhalt" });
    const knoepfe = h("div", { class: "reihe" });
    const zeigeTab = (t) => {
      tab = t; this._ergTab = t;
      setze(tabs, 
        h("button", { class: t === "auswertung" ? "an" : "", onclick: () => zeigeTab("auswertung") }, icon("mdi:chart-bar"), h("span", null, "Auswertung")),
        h("button", { class: t === "einzeln" ? "an" : "", onclick: () => zeigeTab("einzeln") }, icon("mdi:account-details-outline"), h("span", null, "Einzeln")),
        pk.length ? h("button", { class: t === "papierkorb" ? "an" : "", onclick: () => zeigeTab("papierkorb") }, icon("mdi:delete-outline"), h("span", null, "Papierkorb"), h("span", { class: "tab-zahl" }, String(pk.length))) : null);
      if (t === "papierkorb") {
        setze(knoepfe, 
          h("button", { class: "btn", onclick: () => this._pkAntwort(info, null, "antwort_wiederherstellen", "papierkorb") }, icon("mdi:restore"), "Alle wiederherstellen"),
          h("button", { class: "btn gefahr-t", onclick: () => this._pkAntwort(info, null, "antwort_endgueltig", "papierkorb", pk.length) }, icon("mdi:delete-forever-outline"), "Papierkorb leeren"));
        setze(inhalt, h("div", { class: "hinweis warn" }, "Gelöschte Antworten zählen nicht in Auswertung und Excel. Endgültig weg sind sie erst, wenn du sie hier löschst."),
          ...this._einzeln(spaltenPk, pk, info, "papierkorb"));
      } else {
        setze(knoepfe,
          h("div", { class: "export-gruppe" },
            h("span", { class: "export-label" }, "Ergebnisse exportieren:"),
            h("button", { class: "btn", disabled: !antworten.length, title: "Excel herunterladen", onclick: () => this._excel(def, spalten, antworten, info) }, icon("mdi:microsoft-excel"), "Excel"),
            h("button", { class: "btn", disabled: !antworten.length, title: "PDF herunterladen oder teilen", onclick: () => this._exportDialog("pdf", t, def, spalten, antworten, info) }, icon("mdi:file-pdf-box"), "PDF"),
            h("button", { class: "btn", disabled: !antworten.length, title: "JPG herunterladen oder teilen", onclick: () => this._exportDialog("jpg", t, def, spalten, antworten, info) }, icon("mdi:file-image-outline"), "JPG")),
          antworten.length ? h("span", { class: "export-trenner", "aria-hidden": "true" }) : null,
          antworten.length ? h("button", { class: "btn gefahr-t", title: "Alle Antworten in den Papierkorb", onclick: () => this._ergebnisseLoeschen(info, () => this._ergebnisse(id, "papierkorb")) }, icon("mdi:delete-sweep-outline"), h("span", { class: "nur-breit" }, "Alle in den Papierkorb")) : null);
        setze(inhalt, ...(t === "auswertung" ? this._auswertung(spalten, antworten) : this._einzeln(spalten, antworten, info, "aktiv")));
      }
    };
    const chips = [
      ab === "aktuell" ? h("span", { class: "chip " + info.status }, STATUS[info.status]) : h("span", { class: "chip " + (ab === "papierkorb" ? "geschlossen" : "neutral") }, ab === "archiv" ? "Archiviert" : "Im Papierkorb"),
      h("span", { class: "chip neutral" }, anzahlText(antworten.length)),
    ];
    const kopf = h("div", { class: "kopf" },
      h("button", { class: "btn icon", title: "Zurück", "aria-label": "Zurück zur Liste", onclick: () => this._liste() }, icon("mdi:arrow-left")),
      h("div", { class: "kopf-titel" }, h("h1", null, info.titel || "Ergebnisse"), h("div", { class: "chips" }, ...chips)),
      h("div", { class: "kopf-k" },
        h("button", { class: "btn", title: "Neu laden", "aria-label": "Neu laden", onclick: () => this._ergebnisse(id, tab) }, icon("mdi:refresh")),
        ab === "aktuell" ? h("button", { class: "btn", onclick: () => this._editor(id) }, icon("mdi:pencil"), h("span", { class: "nur-breit" }, "Bearbeiten")) : null));
    this._zeige(kopf, h("div", { class: "erg-leiste" }, tabs, knoepfe), inhalt);
    zeigeTab(tab);
  }

  async _pkAntwort(info, a, aktion, zurueck, anzahlAlle) {
    if (aktion === "antwort_endgueltig") {
      const text = a ? "Diese Antwort wird unwiderruflich gelöscht." : `${anzahlText(anzahlAlle)} im Papierkorb ${anzahlAlle === 1 ? "wird" : "werden"} unwiderruflich gelöscht.`;
      if (!(await this._frage("Endgültig löschen?", text, "Endgültig löschen"))) return;
    }
    try {
      await this._ruf(aktion, { id: info.id, antwort_id: a ? a.id : null });
      this._toast({ antwort_loeschen: "In den Papierkorb verschoben", antwort_wiederherstellen: "Wiederhergestellt", antwort_endgueltig: "Endgültig gelöscht" }[aktion]);
      this._ergebnisse(info.id, zurueck);
    } catch (e) { this._fehler(e); }
  }

  _auswertung(spalten, antworten) {
    if (!antworten.length) return [h("div", { class: "leer gross" }, icon("mdi:inbox-outline"), h("p", null, "Noch keine Antworten."))];
    return spalten.map((sp) => {
      const werte = antworten.map((a) => (a.a || {})[sp.id]).filter((w) => w != null && w !== "");
      const kopf = h("div", { class: "aw-kopf" }, h("h3", null, sp.titel), h("span", { class: "hilfe" }, `${werte.length} ${werte.length === 1 ? "Antwort" : "Antworten"}`));
      const box = h("div", { class: "karte-e aw" }, kopf);
      const balken = (label, n, gesamt) => h("div", { class: "balken" },
        h("div", { class: "balken-label" }, h("span", null, label), h("span", { class: "zahl-r" }, `${n} · ${gesamt ? Math.round((n / gesamt) * 100) : 0} %`)),
        h("div", { class: "balken-spur" }, h("div", { style: { width: (gesamt ? (n / gesamt) * 100 : 0) + "%" } })));
      if (sp.typ === "auswahl") {
        const zaehl = {}, sonst = [];
        for (const w of werte) for (const o of w.o || []) { zaehl[o] = (zaehl[o] || 0) + 1; if (o === "_s" && w.s) sonst.push(w.s); }
        const ids = Object.keys(sp.optionen).filter((id) => !sp.optionen[id].endsWith("(entfernt)") || zaehl[id]);
        if (zaehl._s || (sp.karte && sp.karte.sonstiges)) ids.push("_s");
        const maxe = {};
        if (sp.karte && sp.karte.kontingent) for (const o of sp.karte.optionen || []) if (o.max) maxe[o.id] = o.max;
        for (const id of ids) box.append(balken((id === "_s" ? "Sonstiges" : sp.optionen[id]) + (maxe[id] ? T(` (${zaehl[id] || 0} von ${maxe[id]} Plätzen)`) : ""), zaehl[id] || 0, werte.length));
        if (sp.karte && sp.karte.mehrfach) box.append(h("span", { class: "hilfe" }, "Mehrfachauswahl – Anteile bezogen auf alle, die die Frage beantwortet haben."));
        if (sonst.length) box.append(h("details", { class: "texte" }, h("summary", null, T(`Sonstiges-Angaben (${sonst.length})`)), h("ul", null, ...sonst.map((t) => h("li", null, t)))));
      } else if (sp.typ === "sterne" || sp.typ === "skala") {
        const lo = sp.typ === "sterne" ? 1 : (sp.karte ? sp.karte.von : Math.min(...werte));
        const hi = sp.typ === "sterne" ? 5 : (sp.karte ? sp.karte.bis : Math.max(...werte));
        const schnitt = werte.length ? werte.reduce((s, x) => s + x, 0) / werte.length : 0;
        box.append(h("div", { class: "schnitt" },
          h("span", { class: "gross-zahl" }, werte.length ? schnitt.toFixed(1).replace(".", ",") : "–"),
          h("span", { class: "hilfe" }, sp.typ === "sterne" ? "von 5 Sternen" : `Durchschnitt (Skala ${lo}–${hi}${sp.karte && sp.karte.links ? `: ${sp.karte.links} … ${sp.karte.rechts}` : ""})`)));
        for (let w = hi; w >= lo; w--) box.append(balken(sp.typ === "sterne" ? "★".repeat(w) : String(w), werte.filter((x) => x === w).length, werte.length));
      } else if (sp.typ === "raster") {
        const zeilen = Object.keys(sp.zeilen).filter((z) => !sp.zeilen[z].endsWith("(entfernt)") || werte.some((w) => w[z]));
        const spalten = Object.keys(sp.spaltenText).filter((c) => !sp.spaltenText[c].endsWith("(entfernt)") || werte.some((w) => Object.values(w).includes(c)));
        const tab = h("table", { class: "raster-tab" },
          h("thead", null, h("tr", null, h("th", null, ""), ...spalten.map((c) => h("th", null, sp.spaltenText[c])))),
          h("tbody", null, ...zeilen.map((z) => {
            const n = spalten.map((c) => werte.filter((w) => w[z] === c).length);
            const summe = n.reduce((a, b) => a + b, 0), top = Math.max(...n);
            return h("tr", null, h("th", null, sp.zeilen[z]), ...n.map((x) => h("td", { class: x && x === top ? "top" : "", style: { "--anteil": summe ? x / summe : 0 } }, String(x))));
          })));
        box.append(h("div", { class: "tab-huelle" }, tab));
      } else if (sp.typ === "zahl") {
        const z = werte.filter((x) => typeof x === "number");
        const summe = z.reduce((a, b) => a + b, 0);
        const ein = sp.karte && sp.karte.einheit ? " " + sp.karte.einheit : "";
        box.append(h("div", { class: "kennzahlen" },
          ...[["Summe", summe], ["Durchschnitt", z.length ? summe / z.length : null], ["Kleinster Wert", z.length ? Math.min(...z) : null], ["Größter Wert", z.length ? Math.max(...z) : null]]
            .map(([n, v]) => h("div", null, h("span", { class: "hilfe" }, n), h("strong", null, v == null ? "–" : zahlAnzeige(Math.round(v * 100) / 100) + ein)))));
      } else if (sp.typ === "datum") {
        const zaehl = {};
        for (const w of werte) zaehl[w] = (zaehl[w] || 0) + 1;
        const sortiert = Object.keys(zaehl).sort();
        box.append(...sortiert.map((w) => balken(datumAnzeige(w, sp.karte && sp.karte.art), zaehl[w], werte.length)));
      } else {
        const liste = h("ul", { class: "textliste" }, ...werte.slice(0, 20).map((t) => h("li", null, t)));
        box.append(liste);
        if (werte.length > 20) box.append(h("button", { class: "btn flach", onclick: (e) => { liste.replaceChildren(...werte.map((t) => h("li", null, t))); e.currentTarget.remove(); } }, `Alle ${werte.length} anzeigen`));
      }
      return box;
    });
  }

  _einzeln(spalten, antworten, info, modus) {
    if (!antworten.length) return [h("div", { class: "leer gross" }, icon("mdi:inbox-outline"), h("p", null, "Noch keine Antworten."))];
    const pk = modus === "papierkorb";
    const nummer = new Map((this._erg.antworten || []).concat(this._erg.papierkorb || []).sort((x, y) => (x.zeit || "").localeCompare(y.zeit || "")).map((x, i) => [x.id, i + 1]));
    const reihe = pk ? antworten.slice().sort((x, y) => (y.geloescht_am || "").localeCompare(x.geloescht_am || "")) : antworten.slice().reverse();
    return reihe.map((a) => h("div", { class: "karte-e einzel" + (pk ? " im-pk" : "") },
      h("div", { class: "aw-kopf" },
        h("h3", null, `#${nummer.get(a.id) || "?"}`, h("span", { class: "hilfe" }, " · " + datum(a.zeit) + (pk && a.geloescht_am ? " · gelöscht " + datum(a.geloescht_am) : ""))),
        pk
          ? h("div", { class: "reihe" },
              h("button", { class: "btn icon klein", title: "Wiederherstellen", "aria-label": "Antwort wiederherstellen", onclick: () => this._pkAntwort(info, a, "antwort_wiederherstellen", "papierkorb") }, icon("mdi:restore")),
              h("button", { class: "btn icon klein gefahr-t", title: "Endgültig löschen", "aria-label": "Antwort endgültig löschen", onclick: () => this._pkAntwort(info, a, "antwort_endgueltig", "papierkorb") }, icon("mdi:delete-forever-outline")))
          : h("button", { class: "btn icon klein", title: "In den Papierkorb", "aria-label": "Antwort in den Papierkorb", onclick: () => this._pkAntwort(info, a, "antwort_loeschen", "einzeln") }, icon("mdi:delete-outline"))),
      h("dl", null, ...spalten.flatMap((sp) => {
        const w = (a.a || {})[sp.id];
        if (w == null || w === "") return [];
        const txt = sp.typ === "sterne" ? "★".repeat(w) + "☆".repeat(5 - w) : String(wertText(sp, w));
        return [h("dt", null, sp.titel), h("dd", null, txt)];
      }))));
  }

  /* Dialog vor dem Export: Einzeln = Reihenfolge + Antworten, Auswertung = Fragen.
     Auswahl wird je Umfrage/Ansicht bis zum Neuladen gemerkt (abgewählte IDs, neue sind an). */
  async _exportDialog(format, tab, def, spalten, antworten, info) {
    if (this._exportLaeuft || !antworten.length) return;
    const einzeln = tab === "einzeln", label = format.toUpperCase();
    const nummer = new Map((this._erg.antworten || []).concat(this._erg.papierkorb || []).sort((x, y) => (x.zeit || "").localeCompare(y.zeit || "")).map((x, i) => [x.id, i + 1]));
    const schl = info.id + "|" + tab;
    const merk = (this._exportWahl = this._exportWahl || {})[schl] || { aus: [], ordnung: "ab" };
    const eintraege = einzeln
      ? antworten.map((a) => ({ id: a.id, text: `#${nummer.get(a.id) || "?"} · ${datum(a.zeit)}`, n: nummer.get(a.id) || 0 })).sort((x, y) => y.n - x.n)
      : spalten.map((sp) => ({ id: sp.id, text: sp.titel }));
    const wort = einzeln ? ["Antwort", "Antworten"] : ["Frage", "Fragen"];
    const boxen = eintraege.map((e) => h("input", { type: "checkbox", checked: !merk.aus.includes(e.id), value: e.id }));
    const zusammen = h("span", { class: "wahl-text" });
    let knoepfe = [];
    const pruefen = () => {
      const n = boxen.filter((x) => x.checked).length, alle = eintraege.length;
      zusammen.textContent = n === alle ? `Alle ${alle} ${alle === 1 ? wort[0] : wort[1]}` : n ? `${n} von ${alle} ${alle === 1 ? wort[0] : wort[1]}` : `Keine ${wort[0] === "Frage" ? "Frage" : "Antwort"} ausgewählt`;
      knoepfe.forEach((k) => (k.disabled = !n));
    };
    boxen.forEach((x) => x.addEventListener("change", pruefen));
    const alleSetzen = (w) => { boxen.forEach((x) => (x.checked = w)); pruefen(); };
    const zeilen = eintraege.map((e, i) => h("label", { class: "wahl-z" }, boxen[i], h("span", null, e.text)));
    const wahlListe = h("div", { class: "wahl-liste" }, ...zeilen);
    const wahl = h("details", { class: "wahl" },
      h("summary", null, zusammen, icon("mdi:chevron-down")),
      h("div", { class: "wahl-k" },
        h("button", { type: "button", class: "btn flach klein", onclick: () => alleSetzen(true) }, "Alle"),
        h("button", { type: "button", class: "btn flach klein", onclick: () => alleSetzen(false) }, "Keine")),
      wahlListe);
    let ordnung = null;
    if (einzeln) {
      ordnung = h("select", { class: "eingabe" },
        h("option", { value: "ab" }, "Absteigend (neueste zuerst)"),
        h("option", { value: "auf" }, "Aufsteigend (älteste zuerst)"));
      ordnung.value = merk.ordnung === "auf" ? "auf" : "ab";
      const sortieren = () => wahlListe.replaceChildren(...(ordnung.value === "auf" ? zeilen.slice().reverse() : zeilen));
      ordnung.addEventListener("change", sortieren); sortieren();
    }
    const inhalt = h("div", { class: "export-dlg" },
      ordnung ? this._feld("Reihenfolge", ordnung) : null,
      h("div", { class: "feld" }, h("span", { class: "feld-label" }, einzeln ? "Antworten" : "Fragen"), wahl));
    const warte = this._dialog({ titel: label + " erstellen", text: einzeln ? "Einzelantworten" : "Auswertung", inhalt,
      knoepfe: [{ text: "Abbrechen", wert: null }, { text: "Teilen", wert: "teilen" }, { text: "Herunterladen", wert: "herunterladen", haupt: true }] });
    knoepfe = [...this.shadowRoot.querySelectorAll(".dlg-hg .dlg-k .btn")].slice(1);
    pruefen();
    const aktion = await warte;
    const gewaehlt = new Set(boxen.filter((x) => x.checked).map((x) => x.value));
    this._exportWahl[schl] = { aus: eintraege.map((e) => e.id).filter((id) => !gewaehlt.has(id)), ordnung: ordnung ? ordnung.value : merk.ordnung };
    if (!aktion || !gewaehlt.size) return;
    let bloecke, unter;
    if (einzeln) {
      const liste = antworten.filter((a) => gewaehlt.has(a.id)).sort((x, y) => (nummer.get(x.id) || 0) - (nummer.get(y.id) || 0));
      if (ordnung.value !== "auf") liste.reverse();
      bloecke = exportEinzeln(spalten, liste, nummer);
      unter = "Einzelantworten · " + (liste.length === antworten.length ? anzahlText(antworten.length) : `${liste.length} von ${anzahlText(antworten.length)}`) +
        (ordnung.value === "auf" ? " · älteste zuerst" : "");
    } else {
      const sps = spalten.filter((sp) => gewaehlt.has(sp.id));
      bloecke = exportAuswertung(sps, antworten);
      unter = "Auswertung · " + anzahlText(antworten.length) + (sps.length === spalten.length ? "" : ` · ${sps.length} von ${spalten.length} Fragen`);
    }
    await this._export(format, aktion, einzeln, def, info, bloecke, unter);
  }

  async _export(format, aktion, einzeln, def, info, bloecke, unter) {
    if (this._exportLaeuft) return;
    this._exportLaeuft = true;
    try {
      this._toast(format === "pdf" ? "PDF wird erstellt …" : "Bild wird erstellt …");
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const farbe = /^#[0-9a-fA-F]{6}$/.test(def.farbe || "") ? def.farbe.toUpperCase() : FARBEN[0];
      const titel = info.titel || T("Umfrage");
      const d = { titel, farbe, unter: T(`${unter} · Stand: ${datum(new Date().toISOString())}`), bloecke };
      const blob = format === "pdf" ? await exportPdf(d) : await exportJpg(d);
      const name = titel.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80) + " – " + (einzeln ? "Einzelantworten " : "Auswertung ") +
        new Date().toLocaleDateString("de-DE").replace(/\./g, "-") + "." + format;
      await this._ausgeben(blob, name, aktion === "teilen");
    } catch (e) { this._fehler(e); } finally { this._exportLaeuft = false; }
  }

  /* Datei herunterladen oder über das Teilen-Menü des Geräts weitergeben.
     In der Home-Assistant-App (iOS/Android) gehen im Browser erzeugte Dateien (blob:) nicht –
     dort wird die Datei kurz auf HA abgelegt und über einen signierten Link geöffnet. */
  async _ausgeben(blob, name, teilen) {
    const app = imHaApp();
    if (teilen) {
      const datei = new File([blob], name, { type: blob.type });
      const geht = navigator.share && (!navigator.canShare || navigator.canShare({ files: [datei] }));
      if (geht) {
        const los = () => navigator.share({ files: [datei], title: name });
        try { await los(); return; } catch (e) {
          if (e && e.name === "AbortError") return;
          if (!(e && e.name === "NotAllowedError")) throw e;
        }
        // Erstellen hat zu lange gedauert – der Browser verlangt einen neuen Tipp
        if (await this._dialog({ titel: "Datei ist fertig", text: name, knoepfe: [{ text: "Abbrechen", wert: false }, { text: "Teilen", wert: true, haupt: true }] })) {
          try { await los(); } catch (e) { if (!(e && e.name === "AbortError")) throw e; }
        }
        return;
      }
      if (!app) this._toast("Teilen wird hier nicht unterstützt – die Datei wird heruntergeladen");
    }
    if (app) return this._ueberLink(blob, name, app, teilen);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    if (!teilen) this._toast(name.endsWith(".pdf") ? "PDF erstellt" : "Bild erstellt");
  }

  /* Datei über den Umfrage-Webhook (Einmal-Schlüssel) auf HA ablegen, signierten Link holen
     (10 Minuten gültig) und als echten Link anbieten – den kann die App öffnen bzw. herunterladen */
  async _ueberLink(blob, name, app, teilen) {
    this._toast("Datei wird bereitgestellt …");
    const st = await this._ruf("export_start", { daten: { name } });
    const b64 = await new Promise((ok, nein) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(",") + 1));
      r.onerror = () => nein(new Error("Datei konnte nicht gelesen werden"));
      r.readAsDataURL(blob);
    });
    const antwort = await fetch(st.webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ x: st.schluessel, d: b64 }) });
    if (!antwort.ok) throw new Error("Hochladen fehlgeschlagen (" + antwort.status + ")");
    let s = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((ok) => setTimeout(ok, i < 4 ? 250 : 500));
      s = await this._ruf("export_status", { daten: { schluessel: st.schluessel } });
      if (s.fertig || s.export_fehler) break;
    }
    if (!s || !s.fertig) throw new Error((s && s.export_fehler) || "Die Datei wurde nicht rechtzeitig bereitgestellt");
    const sig = await this._hass.callWS({ type: "auth/sign_path", path: s.pfad, expires: 600 });
    const frage = String(sig.path || "").indexOf("?");
    if (frage < 0) throw new Error("Link konnte nicht erzeugt werden");
    const url = s.pfad.split("/").map((t) => encodeURIComponent(t)).join("/") + sig.path.slice(frage);
    const dateiname = decodeURIComponent(s.pfad.split("/").pop());
    // Ein echter Link (vom Nutzer angetippt) – Android lädt ihn herunter, iOS öffnet ihn mit „Teilen/Sichern“
    const link = h("a", Object.assign({ class: "btn haupt", href: url, target: "_blank", rel: "noopener" }, app === "android" ? { download: dateiname } : {}),
      icon(app === "android" ? "mdi:download" : "mdi:open-in-new"), app === "android" ? "Herunterladen" : "Öffnen");
    const text = app === "android"
      ? (teilen ? "Teilen geht in der App nicht direkt. Lade die Datei herunter und teile sie dann aus den Downloads." : "Tippe auf „Herunterladen“.")
      : "Tippe auf „Öffnen“ – dort kannst du die Datei sichern oder teilen.";
    const zu = this._dialog({ titel: "Datei ist fertig", text, inhalt: h("div", { class: "export-link" }, h("div", { class: "hilfe" }, dateiname + " · Link 10 Minuten gültig"), link),
      knoepfe: [{ text: "Schließen", wert: null }] });
    link.addEventListener("click", () => setTimeout(() => { const k = this.shadowRoot.querySelector(".dlg-hg .dlg-k .btn"); if (k) k.click(); }, 400));
    await zu;
  }

  _excel(def, spalten, antworten, info) {
    try {
      // Raster: eine Spalte je Zeile der Frage
      const xs = [];
      for (const sp of spalten) {
        if (sp.typ === "raster") for (const z of Object.keys(sp.zeilen)) xs.push({ sp, zeile: z, titel: `${sp.titel} – ${sp.zeilen[z]}` });
        else xs.push({ sp, titel: sp.titel });
      }
      const kopf = ["Nr.", T("Eingang"), ...xs.map((x) => x.titel)];
      const zeilen = [kopf, ...antworten.map((a, i) => [i + 1, excelDatum(a.zeit), ...xs.map(({ sp, zeile }) => {
        const w = (a.a || {})[sp.id];
        if (w == null) return "";
        if (zeile) return w[zeile] ? sp.spaltenText[w[zeile]] || "?" : "";
        if (sp.typ === "datum") return excelDatumWert(w, sp.karte && sp.karte.art);
        return typeof w === "number" ? w : wertText(sp, w);
      })])];
      const breiten = [6, 17, ...xs.map(({ sp, titel }) => (sp.typ === "langtext" ? 50 : sp.typ === "sterne" || sp.typ === "skala" || sp.typ === "zahl" ? 14 : Math.min(40, Math.max(16, titel.length * 0.9))))];
      const aus = [[T("Frage"), T("Antwort"), T("Anzahl"), T("Anteil")]];
      for (const sp of spalten) {
        const werte = antworten.map((a) => (a.a || {})[sp.id]).filter((w) => w != null && w !== "");
        if (sp.typ === "auswahl") {
          const zaehl = {};
          for (const w of werte) for (const o of w.o || []) zaehl[o] = (zaehl[o] || 0) + 1;
          const ids = Object.keys(sp.optionen).filter((id) => !sp.optionen[id].endsWith("(entfernt)") || zaehl[id]);
          if (zaehl._s || (sp.karte && sp.karte.sonstiges)) ids.push("_s");
          ids.forEach((id, j) => aus.push([j === 0 ? sp.titel : "", id === "_s" ? "Sonstiges" : sp.optionen[id], zaehl[id] || 0, { p: werte.length ? (zaehl[id] || 0) / werte.length : 0 }]));
        } else if (sp.typ === "sterne" || sp.typ === "skala") {
          const schnitt = werte.length ? Math.round((werte.reduce((s, x) => s + x, 0) / werte.length) * 100) / 100 : "";
          aus.push([sp.titel, "Durchschnitt", schnitt, ""]);
          const lo = sp.typ === "sterne" ? 1 : sp.karte ? sp.karte.von : Math.min(...werte);
          const hi = sp.typ === "sterne" ? 5 : sp.karte ? sp.karte.bis : Math.max(...werte);
          for (let w = hi; w >= lo; w--) { const n = werte.filter((x) => x === w).length; aus.push(["", sp.typ === "sterne" ? w + (w === 1 ? T(" Stern") : T(" Sterne")) : String(w), n, { p: werte.length ? n / werte.length : 0 }]); }
        } else if (sp.typ === "raster") {
          let erste = true;
          for (const z of Object.keys(sp.zeilen)) {
            for (const c of Object.keys(sp.spaltenText)) {
              const n = werte.filter((w) => w[z] === c).length;
              const basis = werte.filter((w) => w[z]).length;
              aus.push([erste ? sp.titel : "", `${sp.zeilen[z]}: ${sp.spaltenText[c]}`, n, { p: basis ? n / basis : 0 }]);
              erste = false;
            }
          }
        } else if (sp.typ === "zahl") {
          const z = werte.filter((x) => typeof x === "number");
          const summe = z.reduce((a, b) => a + b, 0);
          aus.push([sp.titel, "Summe", summe, ""], ["", "Durchschnitt", z.length ? Math.round(summe / z.length * 100) / 100 : "", ""],
            ["", "Kleinster Wert", z.length ? Math.min(...z) : "", ""], ["", "Größter Wert", z.length ? Math.max(...z) : "", ""]);
        } else {
          aus.push([sp.titel, sp.typ === "datum" ? T("Antworten") : T("Textantworten"), werte.length, ""]);
        }
        aus.push(["", "", "", ""]);
      }
      const blob = xlsx([
        { name: T("Antworten"), zeilen, breiten },
        { name: T("Auswertung"), zeilen: aus, breiten: [45, 40, 10, 10], filter: false },
      ]);
      const name = (info.titel || T("Umfrage")).replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80) + T(" – Ergebnisse") + " " + new Date().toLocaleDateString("de-DE").replace(/\./g, "-") + ".xlsx";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      this._toast("Excel-Datei erstellt");
    } catch (e) { this._fehler(e); }
  }
}

/* ------------------------------------------------------------------ */
const CSS = `
:host{display:block;--akzent:var(--primary-color,#009AC7);--r:12px;
  --bg2:var(--secondary-background-color,#E5E5E5);--karte:var(--card-background-color,#fff);
  --feld:var(--input-fill-color,rgba(0,0,0,.035));
  --t1:var(--primary-text-color,#141414);--t2:var(--secondary-text-color,#5E5E5E);--linie:var(--divider-color,rgba(0,0,0,.12));
  --gruen:var(--success-color,#43A047);--rot:var(--error-color,#DB4437);--gelb:#B26A00;--auf-akzent:#fff;}
/* aus der Akzentfarbe abgeleitet – hier (und nicht nur in :host) definiert, damit sie der Umfragefarbe
   im Editor folgen. Mischung mit Karte/Text statt fester Farben: funktioniert im hellen und dunklen Design */
:host,.root,.dlg-hg,.vs-hg{--hell:color-mix(in srgb,var(--akzent) 16%,var(--karte));--akzent-text:color-mix(in srgb,var(--akzent) 78%,var(--t1))}
*{box-sizing:border-box}
.root{max-width:920px;margin:0 auto;padding:16px 12px 24px;color:var(--t1);font-family:var(--paper-font-body1_-_font-family,inherit)}
@media(min-width:700px){.root{padding:24px 24px 32px}}
h1{font-size:24px;margin:0;font-weight:500;line-height:1.25;overflow-wrap:anywhere}
h2{font-size:18px;margin:0;font-weight:500;overflow-wrap:anywhere}
h3{font-size:16px;margin:0;font-weight:500}
ha-icon{--mdc-icon-size:20px;flex:none}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;font:inherit;font-size:14px;font-weight:500;min-height:40px;padding:8px 14px;border-radius:10px;
  border:1px solid var(--linie);background:var(--karte);color:var(--t1);cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent;position:relative}
.btn:hover:not(:disabled){background:var(--bg2)}
.btn:disabled{opacity:.45;cursor:default}
.btn.haupt{background:var(--akzent);border-color:var(--akzent);color:var(--auf-akzent)}
.btn.haupt:hover:not(:disabled){filter:brightness(1.08);background:var(--akzent)}
.btn.gefahr{background:var(--rot);border-color:var(--rot);color:#fff}
.btn.gefahr-t{color:var(--rot)}
.btn.icon{padding:8px;min-width:40px}
.btn.klein{min-height:34px;min-width:34px;padding:5px;border-color:transparent;background:transparent}
.btn.klein ha-icon{--mdc-icon-size:19px}
.btn.flach{border-color:transparent;background:transparent;color:var(--akzent-text);padding-left:6px}
.badge{background:var(--akzent);color:var(--auf-akzent);border-radius:999px;font-size:12px;padding:1px 7px;margin-left:2px}
.kopf{display:flex;align-items:center;gap:10px;margin-bottom:16px;flex-wrap:wrap}
.kopf-titel{flex:1 1 200px;min-width:0;display:flex;flex-direction:column;gap:6px}
.kopf-titel .zahl{color:var(--t2);font-size:14px}
.kopf>.kopf-titel:first-child{flex-direction:row;align-items:baseline;gap:10px}
.kopf-k{display:flex;gap:8px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background:var(--bg2);color:var(--t2);white-space:nowrap}
.chip.aktiv{background:rgba(11,128,67,.14);color:var(--gruen)}
.chip.geschlossen{background:rgba(217,48,37,.12);color:var(--rot)}
.chip.hinweis-chip{background:rgba(227,116,0,.14);color:var(--gelb);white-space:normal}
.hinweis{padding:12px 14px;border-radius:var(--r);margin-bottom:12px;font-size:14px}
.hinweis.warn{background:rgba(227,116,0,.12);color:var(--gelb)}
.hinweis.info{background:var(--bg2);color:var(--t2)}
.warn-klein{color:var(--gelb)}
.pw-box{display:flex;flex-direction:column;gap:6px;padding:10px 0 2px;border-top:1px solid var(--linie)}
.pw-box .feld-label{display:inline-flex;align-items:center;gap:4px}
.pw-box .feld-label ha-icon{--mdc-icon-size:16px}
.pw-box .reihe{flex-wrap:nowrap}
.pw-eingabe{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em}
.pw-meta strong{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--t1);font-weight:600}
.pw-zeile{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:12px;font-size:15px}
.pw-wert{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;background:var(--bg2);padding:2px 8px;border-radius:6px}
.btn.klein-t{min-height:32px;padding:4px 10px;font-size:13px;margin-left:auto}
.ablage-tabs{margin-bottom:14px}
.tab-zahl{font-size:12px;font-weight:600;background:rgba(127,127,127,.18);border-radius:999px;padding:0 7px;margin-left:2px}
.seg button.an .tab-zahl{background:rgba(255,255,255,.25)}
.eintrag.archiv,.eintrag.papierkorb{background:var(--bg2)}
.eintrag.papierkorb h2{color:var(--t2)}
.im-pk{opacity:.85;border-style:dashed}
.chip.neutral{background:var(--bg2);color:var(--t2)}
/* Link-Dialog */
.link-dialog{display:flex;flex-direction:column;gap:12px}
.link-dialog p{margin:0}
.link-box{display:flex;flex-direction:column;gap:6px;border:1px solid var(--linie);border-radius:10px;padding:10px 12px;background:var(--feld)}
.link-text{font-size:17px;font-weight:600;color:var(--akzent-text);text-decoration:none;word-break:break-all}
.link-box-fuss{display:flex;justify-content:flex-start}
.btn.kopier{margin:0;gap:6px}
.btn.kopier ha-icon{--mdc-icon-size:16px}
.btn.kopier.ok{color:var(--gruen);border-color:var(--gruen)}
.lang-link summary{cursor:pointer;font-size:13px;color:var(--t2)}
.lang-link .link-box{margin-top:6px}
.lang-link .link-text{font-size:13px;font-weight:400}
.qr-box{display:flex;gap:14px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--linie);padding-top:12px}
.qr{width:150px;height:150px;background:#fff;border-radius:8px;padding:4px;flex:none}
.qr svg{width:100%;height:100%;display:block}
.qr-k{display:flex;flex-direction:column;gap:8px;align-items:flex-start;flex:1;min-width:140px}
.qr-k .btn{margin:0}
.dlg{width:min(520px,100%)}
/* Benachrichtigung */
.ben-liste{max-height:340px;overflow:auto}
.ben-opt{width:100%;box-sizing:border-box}
.ben-opt .ben-text{flex:1;min-width:0}
.ben-leer{width:24px;flex:none}
.ben-leer-hinweis{padding:8px 10px}
.ben-stern{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border:0;background:none;border-radius:50%;cursor:pointer;color:var(--t2);flex:none;padding:0}
.ben-stern:hover{background:var(--bg2)}
.ben-stern.an{color:#F5A300}
.ben-stern ha-icon{--mdc-icon-size:20px}
.einst-liste{display:flex;flex-direction:column;gap:14px}
.einst{display:flex;flex-direction:column;gap:12px;background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);padding:16px}
.einst h2{display:flex;align-items:center;gap:8px;margin:0;font-size:17px}
.einst h2 ha-icon{--mdc-icon-size:22px;color:var(--akzent-text)}
.einst .hilfe{margin:0}
.einst-symbol-feld{display:flex;align-items:center;gap:10px}
.einst-symbol-feld .eingabe{flex:1}
.einst-symbol ha-icon{--mdc-icon-size:28px}
.ziel-liste{display:flex;flex-direction:column}
.ziel-zeile{display:grid;grid-template-columns:auto minmax(120px,1fr) auto;gap:4px 12px;align-items:center;padding:10px 0;border-top:1px solid var(--linie)}
.ziel-zeile .ziel-id{grid-column:2/4;overflow-wrap:anywhere}
.info-liste{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0;font-size:14px}
.info-liste dt{color:var(--t2)}
.info-liste dd{margin:0;overflow-wrap:anywhere;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}
@media(max-width:600px){.ziel-zeile{grid-template-columns:auto 1fr}.ziel-zeile .schalter{grid-column:1/3}.ziel-zeile .ziel-id{grid-column:1/3}.info-liste{grid-template-columns:1fr}}
.export-gruppe{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.export-label{font-size:13px;font-weight:600;color:var(--t2)}
.export-trenner{width:1px;align-self:stretch;min-height:28px;background:var(--linie);margin:0 6px}
@media(max-width:600px){.export-label{flex-basis:100%}.export-trenner{display:none}}
.qr-bild{display:flex;flex-direction:column;align-items:center;gap:8px;max-width:100%}
.qr-url{font-weight:700;font-size:16px;overflow-wrap:anywhere;text-align:center}
.qr-pw{font-size:15px;text-align:center}
.qr-pw strong{font-family:ui-monospace,Menlo,Consolas,monospace}
.ben{position:relative;align-self:flex-start;max-width:100%}
.ben-knopf{gap:10px;padding:6px 10px 6px 8px;min-height:44px}
.ben-text{overflow:hidden;text-overflow:ellipsis}
.ben-liste{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:6;min-width:240px;background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);
  box-shadow:0 8px 28px rgba(0,0,0,.18);padding:6px;flex-direction:column}
.ben.offen .ben-liste{display:flex}
.ben-opt{display:flex;align-items:center;gap:10px;font:inherit;font-size:14px;text-align:left;background:none;border:0;color:var(--t1);padding:8px 10px;border-radius:8px;cursor:pointer;min-height:44px}
.ben-opt:hover{background:var(--bg2)}
.ben-opt.an{background:var(--hell);color:var(--t1)}
.ben-opt>ha-icon:last-child{margin-left:auto;color:var(--akzent-text)}
.avatare{display:inline-flex}
.avatare .avatar+.avatar{margin-left:-10px}
.avatar{width:30px;height:30px;border-radius:50%;object-fit:cover;border:2px solid var(--karte);background:var(--bg2);flex:none}
.avatar.ersatz{display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;color:var(--auf-akzent);background:var(--akzent)}
/* Bedingungen */
.bed{border-top:1px dashed var(--linie);padding-top:8px}
.bed.an{background:var(--hell);border:1px solid var(--linie);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.bed-kopf{display:flex;align-items:center;gap:8px;color:var(--akzent-text)}
.bed-kopf strong{color:var(--t1);flex:1;font-weight:600;font-size:14px}
.bed .btn.flach{padding-left:0}
.bed-opts{display:flex;flex-wrap:wrap;gap:6px 14px}
.bed-opt{display:inline-flex;align-items:center;gap:6px;font-size:14px;cursor:pointer;min-height:32px}
.bed-opt input{width:18px;height:18px;accent-color:var(--akzent)}
.bed select.eingabe{max-width:100%;flex:1 1 200px}
/* neue Kartentypen */
.seite-e{border-style:dashed;border-color:var(--akzent)}
.seiten-trenner{display:flex;align-items:center;gap:10px;color:var(--akzent-text);font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em}
.seiten-trenner::before,.seiten-trenner::after{content:"";flex:1;border-top:2px dashed var(--akzent);opacity:.5}
.liste-e{display:flex;flex-direction:column;gap:4px}
.sym-zeile .opt-symbol{border-radius:3px;border-width:0;background:var(--t2);height:4px;opacity:.4}
.sym-spalte .opt-symbol{border-radius:999px;height:14px}
.raster-e{display:flex;flex-direction:column;gap:14px}
@media(min-width:700px){.raster-e{flex-direction:row}.raster-e>.feld{flex:1}}
.max-feld{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--t2);flex:none}
.mini-zahl{width:64px!important;min-height:36px;padding:6px 8px;text-align:right}
.kurz-zahl{width:130px!important}
.raster-tab{border-collapse:collapse;font-size:14px;width:100%}
.raster-tab th,.raster-tab td{padding:6px 8px;border-bottom:1px solid var(--linie);text-align:center;white-space:nowrap}
.raster-tab tbody th{text-align:left;font-weight:500;white-space:normal;min-width:110px}
.raster-tab thead th{font-weight:600;color:var(--t2);font-size:12px;white-space:normal}
.raster-tab td{background:color-mix(in srgb, var(--akzent) calc(var(--anteil) * 45%), transparent)}
.raster-tab td.top{font-weight:700}
.tab-huelle{overflow-x:auto;-webkit-overflow-scrolling:touch}
.kennzahlen{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.kennzahlen>div{background:var(--bg2);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:2px}
.kennzahlen strong{font-size:20px;color:var(--akzent-text)}
.leer{display:flex;flex-direction:column;align-items:center;gap:12px;padding:40px 16px;color:var(--t2);text-align:center}
.leer.gross ha-icon{--mdc-icon-size:48px;opacity:.5}
.leer.klein{padding:24px 16px;border:1.5px dashed var(--linie);border-radius:var(--r)}
.leer.fehler{color:var(--rot)}
.spinner{width:28px;height:28px;border:3px solid var(--linie);border-top-color:var(--akzent);border-radius:50%;animation:dreh 0.9s linear infinite}
@keyframes dreh{to{transform:rotate(360deg)}}
/* Liste */
.liste{display:grid;gap:12px}
@media(min-width:900px){.liste{grid-template-columns:1fr 1fr}}
.eintrag{background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:var(--ha-card-box-shadow,none)}
.eintrag-oben{display:flex;gap:8px;align-items:flex-start}
.eintrag-titel{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;cursor:pointer}
.meta{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:13px;color:var(--t2)}
.meta span{display:inline-flex;align-items:center;gap:4px}
.meta ha-icon{--mdc-icon-size:16px}
.eintrag-k{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.eintrag-k .btn{padding:8px 6px}
.menue{position:relative}
.menue-liste{display:none;position:absolute;right:0;top:44px;z-index:5;min-width:220px;background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);
  box-shadow:0 8px 28px rgba(0,0,0,.18);padding:6px;flex-direction:column}
.menue.offen .menue-liste{display:flex}
.export-dlg{display:flex;flex-direction:column;gap:14px;margin-top:6px}
.export-link{display:flex;flex-direction:column;gap:12px;margin-top:6px}
.export-link .btn{text-decoration:none;align-self:flex-start}
.export-link .hilfe{overflow-wrap:anywhere}
.wahl{border:1px solid var(--linie);border-radius:10px;background:var(--feld)}
.wahl summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;cursor:pointer;font-size:15px;min-height:44px}
.wahl summary::-webkit-details-marker{display:none}
.wahl[open] summary{border-bottom:1px solid var(--linie)}
.wahl[open] summary ha-icon{transform:rotate(180deg)}
.wahl-k{display:flex;gap:6px;padding:6px 8px 0}
.wahl-liste{display:flex;flex-direction:column;max-height:min(46vh,360px);overflow:auto;padding:4px 4px 8px}
.wahl-z{display:flex;align-items:flex-start;gap:10px;padding:8px;border-radius:8px;cursor:pointer;font-size:14px;line-height:1.35}
.wahl-z:hover{background:var(--bg2)}
.wahl-z input{width:18px;height:18px;margin:0;flex:none;accent-color:var(--akzent)}
.wahl-z span{overflow-wrap:anywhere}
.menue-liste button{display:flex;align-items:center;gap:10px;font:inherit;font-size:14px;text-align:left;background:none;border:0;color:var(--t1);padding:11px 12px;border-radius:8px;cursor:pointer}
.menue-liste button:hover{background:var(--bg2)}
.menue-liste button.gefahr{color:var(--rot)}
/* Editor */
.editor{display:flex;flex-direction:column;gap:0}
.karte-e{background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);padding:14px 14px 12px;display:flex;flex-direction:column;gap:10px;position:relative;
  box-shadow:var(--ha-card-box-shadow,none);scroll-margin:80px}
@media(min-width:700px){.karte-e{padding:18px 22px 14px}}
.karte-e:focus-within{border-color:var(--akzent);box-shadow:0 0 0 1px var(--akzent)}
.titelkarte-e{border-top:8px solid var(--akzent);margin-bottom:4px}
.eingabe{width:100%;font:inherit;font-size:15px;color:var(--t1);background:var(--feld);border:1px solid transparent;border-bottom:1.5px solid var(--linie);
  border-radius:8px 8px 0 0;padding:10px 12px;outline:none;min-height:44px}
.eingabe:focus{border-bottom-color:var(--akzent)}
textarea.eingabe{resize:none;min-height:64px;line-height:1.45;overflow:hidden}
select.eingabe{width:auto;min-width:72px;cursor:pointer}
.eingabe.fett{font-weight:600;font-size:16px}
.titel-eingabe{font-size:22px!important;font-weight:500;padding:12px}
.link-feld{font-size:14px;margin:6px 0 4px}
.feld{display:flex;flex-direction:column;gap:6px;flex:1;min-width:0}
.feld-label{font-size:13px;font-weight:600;color:var(--t2)}
.hilfe{font-size:12.5px;color:var(--t2);line-height:1.4}
.reihe{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.reihe.zwei{align-items:flex-start}
.reihe.zwei>.feld{flex:1 1 200px}
.mehr-einst summary{cursor:pointer;color:var(--akzent-text);font-size:14px;padding:6px 0;font-weight:500}
.mehr-einst .felder{display:flex;flex-direction:column;gap:16px;margin-top:10px}
.farben{display:flex;gap:10px;flex-wrap:wrap}
.symbol-feld{display:flex;flex-direction:column;gap:12px}
.symbol-kopf{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.symbol-vs{width:48px;height:48px;border-radius:11px;object-fit:cover;flex:none}
.tab-vs{display:inline-flex;align-items:center;gap:8px;max-width:260px;min-width:0;padding:8px 14px;border-radius:10px 10px 0 0;background:var(--bg2);border:1px solid var(--linie);border-bottom:0;font-size:13px;color:var(--t1)}
.tab-vs canvas,.tab-vs img{width:16px;height:16px;flex:none;border-radius:3px;object-fit:cover}
.tab-vs span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.symbol-optionen{display:flex;flex-direction:column;gap:10px}
.emoji-eingabe{width:5.5em!important;font-size:22px;text-align:center}
.emoji-wahl{display:flex;flex-wrap:wrap;gap:6px}
.emoji-wahl button{font-size:24px;line-height:1;width:44px;height:44px;border-radius:10px;border:1px solid var(--linie);background:var(--karte);cursor:pointer;padding:0}
.emoji-wahl button:hover{background:var(--bg2)}
.farbe{width:36px;height:36px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0;box-shadow:inset 0 0 0 2px rgba(255,255,255,.6);position:relative;display:inline-flex;align-items:center;justify-content:center}
.farbe.an{border-color:var(--t1)}
.farbe.eigene{background:var(--bg2);color:var(--t2)}
.farbe.eigene input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.karte-kopf{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:-4px -6px 0 0}
.typ-label{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--akzent-text);text-transform:uppercase;letter-spacing:.04em}
.typ-label ha-icon{--mdc-icon-size:17px}
.karte-k{display:flex;gap:0}
.karte-rumpf{display:flex;flex-direction:column;gap:10px}
.karte-fuss{display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:flex-end;border-top:1px solid var(--linie);padding-top:10px;margin-top:2px}
.schalter{display:inline-flex;align-items:center;gap:10px;font-size:14px;cursor:pointer;min-height:36px;user-select:none}
.schalter input{position:absolute;opacity:0;width:1px;height:1px}
.schiene{width:36px;height:20px;border-radius:999px;background:var(--linie);position:relative;transition:.2s;flex:none}
.schiene::after{content:"";position:absolute;width:16px;height:16px;border-radius:50%;background:#fff;top:2px;left:2px;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.schalter input:checked+.schiene{background:var(--akzent)}
.schalter input:checked+.schiene::after{left:18px}
.schalter input:focus-visible+.schiene{outline:2px solid var(--akzent);outline-offset:2px}
.muster{color:var(--t2);font-size:14px;border-bottom:1.5px dotted var(--linie);padding:8px 2px;width:min(100%,360px)}
.muster.gross{width:100%;height:56px}
.muster.sterne{border:0;font-size:26px;color:var(--linie);letter-spacing:4px}
.optionen-e{display:flex;flex-direction:column;gap:4px}
.opt-e{display:flex;align-items:center;gap:6px}
.opt-e .eingabe{background:transparent;border-radius:0;min-height:40px;padding:8px 6px}
.opt-symbol{width:18px;height:18px;border:2px solid var(--t2);border-radius:50%;flex:none;margin:0 4px;opacity:.6}
.mehrfach .opt-symbol{border-radius:4px}
.sonst-muster{display:none}
.mit-sonst .sonst-muster{display:flex;min-height:40px}
.muster-text{color:var(--t2);font-size:14px;padding:0 6px}
.skala-e{display:flex;flex-direction:column;gap:12px}
.skala-muster{display:flex;gap:4px;flex-wrap:wrap}
.skala-muster span{min-width:30px;height:30px;border:1.5px solid var(--linie);border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;color:var(--t2)}
.medien{display:flex;flex-direction:column;gap:8px}
.medien-vs{max-width:100%;max-height:320px;border-radius:8px;align-self:flex-start;background:#000;object-fit:contain}
.fortschritt{height:6px;border-radius:3px;background:var(--bg2);overflow:hidden;display:none}
.fortschritt.an{display:block}
.fortschritt div{height:100%;width:0;background:var(--akzent);transition:width .2s}
.seg{display:inline-flex;border:1px solid var(--linie);border-radius:10px;overflow:hidden;align-self:flex-start;max-width:100%}
.seg button{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:14px;border:0;background:var(--karte);color:var(--t1);padding:8px 14px;min-height:40px;cursor:pointer;white-space:nowrap}
.seg button+button{border-left:1px solid var(--linie)}
.seg button.an{background:var(--akzent);color:var(--auf-akzent)}
.hinzu-leiste{display:flex;flex-direction:column;align-items:center;padding:6px 0;position:relative}
.hinzu-leiste .btn.hinzu{border-style:dashed;background:transparent;color:var(--t2);min-height:36px;font-size:13px}
.editor>.hinzu-leiste{padding-top:12px}
.editor>.hinzu-leiste .btn.hinzu{color:var(--akzent-text);border-color:var(--akzent);min-height:44px;font-size:14px;width:100%;max-width:360px}
.typen{display:none;grid-template-columns:repeat(2,1fr);gap:6px;width:100%;margin-top:8px;background:var(--karte);border:1px solid var(--linie);border-radius:var(--r);padding:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}
.typen.an{display:grid}
@media(min-width:420px){.typen{grid-template-columns:repeat(3,1fr)}}
@media(min-width:700px){.typen{grid-template-columns:repeat(4,1fr)}}
.typ{display:flex;flex-direction:column;align-items:center;gap:6px;font:inherit;font-size:13px;text-align:center;padding:12px 6px;border-radius:10px;border:1px solid transparent;background:var(--bg2);color:var(--t1);cursor:pointer}
.typ:hover{border-color:var(--akzent)}
.typ ha-icon{color:var(--akzent-text);--mdc-icon-size:24px}
.aktionsleiste{position:sticky;bottom:0;z-index:4;background:var(--karte);border:1px solid var(--linie);border-bottom:0;border-radius:var(--r) var(--r) 0 0;
  margin:20px -4px 0;padding:10px 12px calc(10px + env(safe-area-inset-bottom));
  display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 -4px 16px rgba(0,0,0,.08)}
.aktionsleiste-k{display:flex;gap:8px}
.aktionsleiste-l{display:flex;align-items:center;gap:4px;min-width:0}
.aktionsleiste-l .btn.icon{border-color:transparent;background:transparent;min-width:40px;padding:8px}
.aktionsleiste-l .btn.icon:disabled{opacity:.35}
.aktionsleiste-l .speicher{margin-left:6px}
.kurz-zeile{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.kopier-link{display:inline-flex;align-items:center;gap:2px;min-width:0}
.kopier-link .link-text{font-size:16px}
.btn.icon.klein-k{min-width:34px;min-height:34px;padding:6px;border-color:transparent;background:transparent;--mdc-icon-size:18px}
.link-text.aus{color:var(--t2);text-decoration:line-through;font-size:16px}
.kurz-ziel{display:inline-flex;align-items:center;gap:4px;font-size:13px;color:var(--t2);text-decoration:none;min-width:0;max-width:100%;--mdc-icon-size:16px}
.kurz-ziel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.kurz-ziel ha-icon{vertical-align:-3px;margin-right:4px}
.kurz-ziel:hover{text-decoration:underline}
.kurz-e .eintrag-titel{cursor:default}
.kurz-form{display:flex;flex-direction:column;gap:14px;width:100%;min-width:0}
.kurz-form .eingabe{min-width:0}
.kurz-form .reihe{flex-wrap:nowrap}
.kurz-form .reihe .eingabe,.kurz-praefix .eingabe{flex:1}
.kurz-praefix{display:flex;align-items:center;gap:4px}
.kurz-praefix span{color:var(--t2);font-size:15px;white-space:nowrap}
.kurz-fuss{margin-top:14px;text-align:center}
.chip-knopf{display:inline-flex;align-items:center;gap:4px;font:inherit;font-size:12px;font-weight:600;border:1px solid var(--linie);background:var(--karte);color:var(--t1);border-radius:999px;padding:2px 10px 2px 7px;cursor:pointer;--mdc-icon-size:15px}
.chip-knopf:hover{background:var(--bg2)}
.toast.mit-k{pointer-events:auto;display:flex;align-items:center;justify-content:space-between;gap:14px;width:max-content;min-width:min(320px,calc(100vw - 32px))}
.toast-k{font:inherit;font-weight:600;background:none;border:0;color:#8fd3ff;cursor:pointer;padding:4px 2px;white-space:nowrap}
.speicher{font-size:13px;color:var(--t2);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.speicher.gespeichert{color:var(--gruen)}
.speicher.fehler{color:var(--rot)}
/* Ergebnisse */
.erg-leiste{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.erg-inhalt{display:flex;flex-direction:column;gap:12px}
.aw-kopf{display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.aw-kopf h3{overflow-wrap:anywhere}
.aw-kopf .hilfe{white-space:nowrap}
.aw-kopf>.reihe{flex-wrap:nowrap;gap:2px}
.einzel .aw-kopf h3 .hilfe{white-space:normal}
.eintrag.archiv .chip,.eintrag.papierkorb .chip.neutral{background:var(--karte)}
.balken{display:flex;flex-direction:column;gap:4px}
.balken-label{display:flex;justify-content:space-between;gap:12px;font-size:14px}
.balken-label span:first-child{overflow-wrap:anywhere}
.zahl-r{color:var(--t2);white-space:nowrap;font-variant-numeric:tabular-nums}
.balken-spur{height:10px;border-radius:5px;background:var(--bg2);overflow:hidden}
.balken-spur div{height:100%;background:var(--akzent);border-radius:5px}
.schnitt{display:flex;align-items:baseline;gap:10px}
.gross-zahl{font-size:34px;font-weight:600;color:var(--akzent-text)}
.textliste{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.textliste li,.texte li{background:var(--bg2);border-radius:8px;padding:8px 12px;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}
.texte ul{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.texte summary{cursor:pointer;font-size:14px;color:var(--akzent-text)}
.einzel dl{margin:0;display:grid;grid-template-columns:1fr;gap:2px 16px}
.einzel dt{font-size:13px;color:var(--t2);margin-top:8px}
.einzel dd{margin:0;font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere}
@media(min-width:700px){.einzel dl{grid-template-columns:minmax(160px,35%) 1fr}.einzel dt{margin-top:0;padding:6px 0;border-top:1px solid var(--linie)}.einzel dd{padding:6px 0;border-top:1px solid var(--linie)}}
/* Dialoge, Vorschau, Toast */
.dlg-hg,.vs-hg{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px}
.dlg{background:var(--karte);color:var(--t1);border-radius:16px;padding:20px;width:min(460px,100%);box-shadow:0 18px 48px rgba(0,0,0,.3);max-height:90vh;overflow:auto}
.dlg h3{font-size:19px;margin-bottom:8px}
.dlg p{margin:0 0 8px;color:var(--t2);font-size:14.5px;line-height:1.5}
.dlg .ok-text{color:var(--gruen);font-weight:600}
.dlg .warn-text{color:var(--gelb)}
.dlg-k{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap}
.vs-hg{flex-direction:column;justify-content:flex-start;padding:0;background:var(--bg2)}
.vs-leiste{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px max(12px,env(safe-area-inset-left)) 10px 12px;padding-top:calc(10px + env(safe-area-inset-top));background:var(--karte);border-bottom:1px solid var(--linie)}
.vs-huelle{flex:1;width:100%;margin:0 auto;display:flex;transition:max-width .2s}
.vs-rahmen{flex:1;border:0;width:100%;height:100%;background:#fff}
.toast{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translate(-50%,20px);opacity:0;pointer-events:none;z-index:200;
  background:#323232;color:#fff;padding:12px 18px;border-radius:10px;font-size:14px;max-width:calc(100vw - 32px);transition:.25s;box-shadow:0 6px 20px rgba(0,0,0,.25)}
.toast.an{opacity:1;transform:translate(-50%,0)}
.toast.fehler{background:var(--rot)}
@media(max-width:599px){
  .nur-breit{display:none}
  h1{font-size:20px}
  .kopf-k .btn{padding:8px;min-width:40px}
  .aktionsleiste{padding-left:10px;padding-right:10px}
  .aktionsleiste .btn{padding:8px 12px}
  .aktionsleiste .btn.icon,.aktionsleiste-k .btn:not(.haupt){padding:8px;min-width:40px}
  .aktionsleiste-l .speicher{display:none}
  .speicher{font-size:12px;white-space:nowrap;flex:none}
  .eintrag{padding:14px}
  .erg-leiste .seg,.ablage-tabs{width:100%}
  .erg-leiste .reihe .btn{padding:8px 11px}
  .erg-leiste .seg button,.ablage-tabs button{flex:1;justify-content:center;padding:8px 4px;gap:4px}
}
`;

if (!customElements.get("umfragen-card")) customElements.define("umfragen-card", UmfragenCard);
if (!customElements.get("survey-builder-card")) customElements.define("survey-builder-card", class extends UmfragenCard {});
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "survey-builder-card"))
  window.customCards.push({ type: "survey-builder-card", name: "Survey Builder", description: "Build, publish and evaluate surveys (also in the sidebar under Surveys)." });
console.info("%c UMFRAGEN-CARD %c v" + VERSION, "background:#009AC7;color:#fff;padding:2px 6px;border-radius:4px", "");
})();
