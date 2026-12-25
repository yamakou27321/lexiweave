var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var MAX_PROMPT = 2e3;
var MAX_SYSTEM = 3e3;
var MAX_BODY = 2e4;
var MAX_TOKENS = 4096;
var index_default = {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!allowed.includes(origin)) return new Response("Forbidden", { status: 403 });
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin"
    };
    const reply = /* @__PURE__ */ __name((status, body2) => new Response(JSON.stringify(body2), {
      status,
      headers: { ...cors, "Content-Type": "application/json" }
    }), "reply");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply(405, { error: "POST only" });
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.LIMITER.limit({ key: ip });
    if (!success) return reply(429, { error: "rate limited" });
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: "body too large" });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(400, { error: "invalid JSON" });
    }
    const { prompt, system = "", json, schema, temperature, maxTokens } = body || {};
    if (typeof prompt !== "string" || !prompt || typeof system !== "string") return reply(400, { error: "prompt required" });
    if (prompt.length > MAX_PROMPT || system.length > MAX_SYSTEM) return reply(413, { error: "prompt too long" });
    if (!env.GEMINI_API_KEY) return reply(500, { error: "GEMINI_API_KEY is not set" });
    const generationConfig = {
      temperature: typeof temperature === "number" ? temperature : 0.3,
      maxOutputTokens: Math.min(Number(maxTokens) || MAX_TOKENS, MAX_TOKENS)
    };
    if (json) generationConfig.responseMimeType = "application/json";
    if (schema) generationConfig.responseSchema = schema;
    const payload = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig };
    if (system) payload.systemInstruction = { parts: [{ text: system }] };
    const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    let upstream;
    try {
      upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify(payload)
      });
    } catch {
      return reply(502, { error: "upstream unreachable" });
    }
    if (!upstream.ok) return reply(upstream.status === 429 ? 429 : 502, { error: "upstream " + upstream.status });
    const data = await upstream.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
    return text ? reply(200, { text }) : reply(502, { error: "empty response" });
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
