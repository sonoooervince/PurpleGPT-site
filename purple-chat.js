// PurpleGPT-site v2.1 — logica pura della chat reale (testabile).
// Nessuna simulazione. Zero secret nel frontend: le chiavi provider
// stanno SOLO sul server; il token personale vive solo in
// sessionStorage (muore con la scheda), in localStorage solo l'URL.
(function (global) {
  "use strict";
  var KEY = "purple-cloud-config-v2";

  function normalizeUrl(url) {
    url = String(url || "").trim().replace(/\/+$/, "");
    if (!url) throw new Error("URL del backend vuoto.");
    var u;
    try { u = new URL(url); } catch (e) { throw new Error("URL non valido."); }
    var local = ["localhost", "127.0.0.1"].indexOf(u.hostname) >= 0;
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
      throw new Error("L'URL deve iniziare con https:// (http solo su localhost).");
    return url;
  }

  function loadConfig(storage, session) {
    try {
      var d = JSON.parse(storage.getItem(KEY) || "{}");
      var tok = "";
      try { tok = (session || storage).getItem(KEY + "-token") || ""; }
      catch (e) {}
      return {url: d.url || "", token: tok,
              memory: !!d.memory, sessionId: d.sessionId || ""};
    } catch (e) { return {url: "", token: "", memory: false, sessionId: ""}; }
  }

  function saveConfig(storage, cfg, session) {
    var out = {url: cfg.url ? normalizeUrl(cfg.url) : "",
               token: String(cfg.token || "").trim(),
               memory: !!cfg.memory,
               sessionId: cfg.sessionId ||
                 ("web-" + Math.random().toString(36).slice(2, 10))};
    // localStorage: MAI il token. sessionStorage: token di sessione.
    storage.setItem(KEY, JSON.stringify(
      {url: out.url, memory: out.memory, sessionId: out.sessionId}));
    try { (session || storage).setItem(KEY + "-token", out.token); }
    catch (e) {}
    return out;
  }

  function providerBadge(provider, model) {
    return provider ? "\u2601 " + provider + (model ? " \u00b7 " + model : "")
                    : "\u2605 Purple";
  }

  function isConfigured(cfg) { return !!(cfg && cfg.url && cfg.token); }

  function statusText(cfg) {
    if (!isConfigured(cfg))
      return "Backend non configurato: Purple non puo' rispondere da " +
        "questa pagina finche' non inserisci URL e token personale del " +
        "tuo backend (guida nel pacchetto Purple, docs/DEPLOY_CLOUD.md). " +
        "Nessuna risposta simulata.";
    return "Backend configurato: " + cfg.url +
      " — le domande vanno li' e al provider AI scelto sul server.";
  }

  // Parser SSE incrementale: feed(chunk) -> eventi {token|done|error}
  function createSSEParser() {
    var buf = "";
    return {
      feed: function (chunk) {
        buf += chunk;
        var events = [], lines = buf.split("\n");
        buf = lines.pop();
        lines.forEach(function (line) {
          line = line.trim();
          if (line.indexOf("data:") !== 0) return;
          var data = line.slice(5).trim();
          if (data === "[DONE]") { events.push({done: true}); return; }
          try { events.push(JSON.parse(data)); } catch (e) { /* ignora */ }
        });
        return events;
      }
    };
  }

  function buildPayload(history, text, cfg) {
    var messages = history.slice(-20).concat([{role: "user", content: text}]);
    var payload = {messages: messages};
    if (cfg && cfg.memory && cfg.sessionId) {
      payload.memory = true;
      payload.session_id = cfg.sessionId;
    }
    return payload;
  }

  // Chat reale in streaming. fetchImpl iniettabile per i test.
  async function streamChat(cfg, payload, onToken, fetchImpl) {
    if (!isConfigured(cfg)) throw new Error(statusText(cfg));
    var doFetch = fetchImpl || global.fetch;
    var resp = await doFetch(cfg.url + "/chat", {
      method: "POST",
      headers: {"Content-Type": "application/json",
                "Authorization": "Bearer " + cfg.token},
      body: JSON.stringify(payload)
    });
    if (!resp.ok) {
      var detail = "";
      try { detail = (await resp.json()).error || ""; } catch (e) {}
      throw new Error(detail || ("Backend HTTP " + resp.status));
    }
    var parser = createSSEParser(), reply = "", meta = {};
    var reader = resp.body.getReader(), decoder = new TextDecoder();
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      var events = parser.feed(decoder.decode(step.value, {stream: true}));
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (ev.error) throw new Error(ev.error);
        if (ev.token) { reply += ev.token; if (onToken) onToken(ev.token); }
        if (ev.done && ev.provider) meta = ev;
      }
    }
    if (!reply.trim()) throw new Error("Il backend ha risposto vuoto.");
    return {reply: reply, provider: meta.provider || null,
            model: meta.model || null};
  }

  async function checkHealth(cfg, fetchImpl) {
    if (!cfg || !cfg.url) throw new Error("Backend non configurato.");
    var doFetch = fetchImpl || global.fetch;
    var resp = await doFetch(cfg.url + "/health");
    if (!resp.ok) throw new Error("Backend HTTP " + resp.status);
    return resp.json();
  }

  var api = {KEY: KEY, normalizeUrl: normalizeUrl, loadConfig: loadConfig,
             saveConfig: saveConfig, isConfigured: isConfigured,
             statusText: statusText, createSSEParser: createSSEParser,
             buildPayload: buildPayload, streamChat: streamChat,
             providerBadge: providerBadge,
             checkHealth: checkHealth};
  global.PurpleChat = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
