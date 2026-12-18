// Session guard (live Canva test fixes, 18 Dec 2026):
// 1. Status pill shows ONE clean line; "load ho raha hai / intezar"
//    spam collapses to a single message per wait.
// 2. A screen-share/frame/network hiccup is transient: chat and
//    voice stay alive, Punch reconnects, it never ends the session.
// 3. A voice command interrupted by a disconnect is queued and
//    confirmed after reconnect instead of being dropped.
// 4. Design requests: no exact type said -> ask first, never blind
//    click the first item (blank Video Editor bug). A named topic
//    ("pizza menu") -> search that exact phrase, open a match only.

const LOADING_RE =
  /load ho|loading|intezar|wait kar|rukiye|ruk jao|thoda ruk|page khul|connecting|jud raha|reconnect/i;

class StatusGate {
  constructor({ loadingWindowMs = 10000, maxLen = 110 } = {}) {
    this.loadingWindowMs = loadingWindowMs;
    this.maxLen = maxLen;
    this.lastText = "";
    this.lastLoadingAt = -Infinity;
  }
  // Returns the one line to show, or null to stay silent.
  accept(text, now = Date.now()) {
    const line = String(text || "")
      .split("\n")[0]
      .trim()
      .slice(0, this.maxLen);
    if (!line) return line; // clearing the pill is always allowed
    if (line === this.lastText) return null;
    if (LOADING_RE.test(line)) {
      if (now - this.lastLoadingAt < this.loadingWindowMs) return null;
      this.lastLoadingAt = now;
    }
    this.lastText = line;
    return line;
  }
  reset() {
    this.lastText = "";
    this.lastLoadingAt = -Infinity;
  }
}

// Errors that must NOT kill chat/voice: screen capture, frame,
// share, socket and 503-style hiccups. Auth/quota errors are real.
const TRANSIENT_RE =
  /screen (frame|share|sharing|capture)|frame not ready|missing .*frame|disconnected|connection (was reset|timed out|failed)|upload stalled|temporarily unavailable|\b503\b|network|econnreset|etimedout|socket/i;
const FATAL_RE = /api key|check your .*key|quota|credits|rate limit|sign in/i;
function isTransientSessionError(message) {
  const text = String(message || "");
  if (FATAL_RE.test(text)) return false;
  return TRANSIENT_RE.test(text);
}

class PendingVoiceQueue {
  constructor({ maxAgeMs = 5 * 60 * 1000, max = 3 } = {}) {
    this.maxAgeMs = maxAgeMs;
    this.max = max;
    this.items = [];
  }
  push(text, now = Date.now()) {
    const clean = String(text || "").trim().slice(0, 500);
    if (!clean) return false;
    if (this.items.some((i) => i.text === clean)) return false;
    this.items.push({ text: clean, at: now });
    while (this.items.length > this.max) this.items.shift();
    return true;
  }
  // After reconnect: hand back fresh commands once, then clear.
  take(now = Date.now()) {
    const fresh = this.items
      .filter((i) => now - i.at <= this.maxAgeMs)
      .map((i) => i.text);
    this.items = [];
    return fresh;
  }
  get size() {
    return this.items.length;
  }
}

const DESIGN_TYPES = [
  "pizza menu", "menu", "poster", "logo", "thumbnail", "presentation",
  "resume", "invitation", "flyer", "banner", "instagram post", "reel",
  "video", "brochure", "certificate", "id card", "business card",
  "youtube banner", "story", "wallpaper", "pamphlet", "leaflet",
];
const DESIGN_INTENT_RE =
  /\b(canva|design|template)\b/i;
const DESIGN_ACTION_RE =
  /\b(kholo|khol|banao|bana|create|new|naya|open|karna hai|chahiye|design karo|make)\b/i;
const FILLER_RE =
  /\b(canva|mein|me|par|ka|ki|ke|ek|new|naya|design|template|kholo|khol|banao|bana|create|open|karna|hai|karo|chahiye|please|mujhe|muje|for|a|the|in|on)\b/gi;

// {action:"none"} | {action:"ask"} | {action:"search", query}
function designIntent(command) {
  const text = String(command || "").trim();
  if (!DESIGN_INTENT_RE.test(text) || !DESIGN_ACTION_RE.test(text))
    return { action: "none" };
  const lower = " " + text.toLowerCase() + " ";
  const type = DESIGN_TYPES.find((t) => lower.includes(" " + t + " ") || lower.includes(" " + t));
  const topic = text
    .replace(/[,.;:!?]+/g, " ")
    .replace(FILLER_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  // Exact type/topic named ("pizza menu", "logo banao"): search it.
  if (type) {
    const query = topic && topic !== type ? topic : type;
    return { action: "search", query };
  }
  if (topic && topic.length > 2 && !/^(kuch|koi|anything|something)$/.test(topic))
    return { action: "search", query: topic };
  // "new design kholo" with no type: ask, never blind-click first item.
  return { action: "ask" };
}

const DESIGN_ASK =
  "Kaunsa design banau Aarif? Jaise pizza menu, poster, logo, thumbnail ya presentation — naam boliye, main Canva me wahi search karke matching template khol dunga. Bina type jaane main koi blank design nahi kholunga.";

module.exports = {
  StatusGate,
  PendingVoiceQueue,
  isTransientSessionError,
  designIntent,
  DESIGN_ASK,
  LOADING_RE,
};
