// OpenUltron-style secret scrubbing: anything that looks like a key,
// token, password, OTP or card number is masked BEFORE text leaves
// the laptop for a cloud model. Local storage is untouched; only the
// copy sent over the network is scrubbed.
const PATTERNS = [
  // Provider API keys
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[API key hidden]"],
  [/\bsk-[0-9A-Za-z_-]{16,}\b/g, "[API key hidden]"],
  [/\bgh[pousr]_[0-9A-Za-z]{20,}\b/g, "[token hidden]"],
  [/\bgithub_pat_[0-9A-Za-z_]{20,}\b/g, "[token hidden]"],
  [/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, "[token hidden]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[key hidden]"],
  // JWTs and bearer tokens
  [/\beyJ[0-9A-Za-z_-]{8,}\.[0-9A-Za-z_-]{8,}\.[0-9A-Za-z_-]{8,}\b/g, "[token hidden]"],
  [/\bBearer\s+[0-9A-Za-z._~+/-]{12,}=*/gi, "Bearer [hidden]"],
  // key = value style secrets
  [
    /\b(password|passcode|passwd|pwd|otp|pin|cvv|api[_-]?key|secret|token)\s*[:=]\s*\S+/gi,
    "$1: [hidden]",
  ],
  // Card-like numbers (13-19 digits, optional spaces/dashes)
  [/\b(?:\d[ -]?){12,18}\d\b/g, "[number hidden]"],
];

function scrubSecrets(text) {
  let out = String(text ?? "");
  for (const [pattern, replacement] of PATTERNS)
    out = out.replace(pattern, replacement);
  return out;
}

function scrubHistory(history) {
  if (!Array.isArray(history)) return history;
  return history.map((m) =>
    m && typeof m.content === "string"
      ? { ...m, content: scrubSecrets(m.content) }
      : m,
  );
}

module.exports = { scrubSecrets, scrubHistory };
