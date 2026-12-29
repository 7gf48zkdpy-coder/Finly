// Finly — petit serveur Cloudflare : sert les fichiers de l'appli et répond à /api/ia.
// /api/ia fait lire un texte et des photos à une IA hébergée par Cloudflare (Workers AI).
// Réservé aux comptes connectés. Rien n'est enregistré : ni photo, ni texte.
const SUPABASE_URL = "https://kfyblltpzbbkbqcgcgyu.supabase.co";
const SUPABASE_KEY = "sb_publishable_59-vAMgtakYJx58HkFoXjQ_57HSY7FH"; // clé publique, comme dans cloud.js
// le second modèle ne sert que si le premier est en panne
const MODELS = [
  ["@cf/google/gemma-4-26b-a4b-it", { max_completion_tokens: 6000, chat_template_kwargs: { enable_thinking: false } }],
  ["@cf/meta/llama-4-scout-17b-16e-instruct", { max_tokens: 4000 }]
];
const ORIGINS = ["https://finly-app-fc4j.netlify.app"]; // autres adresses de Finly autorisées à utiliser l'IA
const MAX_IMAGES = 6, MAX_BODY = 12e6, MAX_PROMPT = 24000;

const reply = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function account(request) {
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_KEY, authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id && !u.is_anonymous ? u : null;
}

export function textOf(r) {
  if (!r) return "";
  if (typeof r === "string") return r;
  const m = r.choices && r.choices[0] && r.choices[0].message;
  if (m && typeof m.content === "string") return m.content;
  if (m && Array.isArray(m.content)) return m.content.map(p => p.text || "").join("");
  if (typeof r.response === "string") return r.response;
  if (r.response && typeof r.response === "object") return JSON.stringify(r.response);
  return "";
}

async function ia(request, env) {
  if (request.method !== "POST") return reply({ error: "method" }, 405);
  if (+(request.headers.get("content-length") || 0) > MAX_BODY) return reply({ error: "too_large" }, 413);
  if (!(await account(request))) return reply({ error: "not_connected" }, 401);
  let b;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply({ error: "too_large" }, 413);
    b = JSON.parse(raw);
  } catch (e) { return reply({ error: "bad_request" }, 400); }
  const prompt = String((b && b.prompt) || "");
  const images = Array.isArray(b && b.images) ? b.images : [];
  if (!prompt || prompt.length > MAX_PROMPT || images.length > MAX_IMAGES) return reply({ error: "bad_request" }, 400);
  if (!images.every(x => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x))) return reply({ error: "image_rejected" }, 400);
  const content = images.length
    ? images.map(url => ({ type: "image_url", image_url: { url } })).concat([{ type: "text", text: prompt }])
    : prompt;
  let last = "empty";
  for (const [model, options] of MODELS) {
    try {
      const text = textOf(await env.AI.run(model, { messages: [{ role: "user", content }], temperature: 0.1, ...options }));
      if (text) return reply({ text });
      last = "empty";
      console.error("ia", model, "réponse vide");
    } catch (e) {
      const m = String((e && e.message) || e);
      console.error("ia", model, m.slice(0, 300));
      // quota gratuit du jour atteint : inutile d'essayer l'autre modèle
      if (/4006|3036|neuron|allocation/i.test(m)) return reply({ error: "rate_limited" }, 429);
      const n = m.match(/\b\d{4}\b/);
      last = /3040|capacity/i.test(m) ? "rate_limited" : "ia" + (n ? "_" + n[0] : "");
    }
  }
  return reply({ error: last }, last === "rate_limited" ? 429 : 502);
}

/* Trading 212 : lecture des positions, rien d'autre.
   Les codes arrivent avec la demande, servent à cet appel et ne sont ni enregistrés ni écrits dans les journaux.
   Les deux adresses sont fixes et en GET : ce serveur ne sait pas passer d'ordre. */
const T212 = "https://live.trading212.com/api/v0/equity/";
async function t212(request) {
  if (request.method !== "POST") return reply({ error: "method" }, 405);
  if (!(await account(request))) return reply({ error: "not_connected" }, 401);
  let b;
  try { const raw = await request.text(); if (raw.length > 2000) throw 0; b = JSON.parse(raw); } catch (e) { return reply({ error: "bad_request" }, 400); }
  const id = String((b && b.id) || ""), secret = String((b && b.secret) || "");
  if (!/^[\x21-\x7e]{10,300}$/.test(id) || !/^[\x21-\x7e]{10,300}$/.test(secret) || id.includes(":")) return reply({ error: "bad_request" }, 400);
  const get = path => fetch(T212 + path, { method: "GET", redirect: "manual", headers: { "user-agent": "Finly/1.0", authorization: "Basic " + btoa(id + ":" + secret), accept: "application/json" } });
  try {
    const [p, s] = await Promise.all([get("positions"), get("account/summary").catch(() => null)]);
    if (!p.ok) return reply({ error: { 401: "t212_key", 403: "t212_scope", 429: "rate_limited" }[p.status] || "t212_" + p.status }, p.status === 429 ? 429 : 502);
    const list = await p.json();
    if (!Array.isArray(list)) return reply({ error: "t212_format" }, 502);
    const sum = s && s.ok ? await s.json().catch(() => null) : null, cash = sum && sum.cash;
    const lines = list.map(x => ({
      name: String((x.instrument && x.instrument.name) || (x.instrument && x.instrument.ticker) || ""),
      ticker: String((x.instrument && x.instrument.ticker) || ""),
      isin: String((x.instrument && x.instrument.isin) || ""),
      q: +x.quantity || 0,
      value: +(x.walletImpact && x.walletImpact.currentValue) || 0,
      cost: +(x.walletImpact && x.walletImpact.totalCost) || 0
    })).filter(x => x.name && x.q > 0 && x.value > 0);
    const cur = (sum && sum.currency) || (list[0] && list[0].walletImpact && list[0].walletImpact.currency) || "EUR";
    return reply({ lines, currency: cur, cash: cash ? (+cash.availableToTrade || 0) + (+cash.inPies || 0) : null });
  } catch (e) {
    console.error("t212", String((e && e.name) || "erreur"), String((e && e.message) || "").replaceAll(secret, "***").replaceAll(id, "***").slice(0, 200));
    return reply({ error: "t212_reseau" }, 502);
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname, api = { "/api/ia": ia, "/api/t212": t212 }[path];
    if (api) {
      const origin = request.headers.get("origin"), ok = ORIGINS.includes(origin);
      const r = request.method === "OPTIONS" ? new Response(null, { status: 204 }) : await api(request, env);
      if (ok) {
        r.headers.set("access-control-allow-origin", origin);
        r.headers.set("access-control-allow-methods", "POST, OPTIONS");
        r.headers.set("access-control-allow-headers", "authorization, content-type");
        r.headers.set("access-control-max-age", "86400");
      }
      r.headers.set("vary", "origin");
      return r;
    }
    return env.ASSETS.fetch(request);
  }
};
