// "Pluto ko report copy karo" — one-tap diagnostic report Aarif can
// paste in chat so Pluto fixes from real state, not guesses.
// Safety: every line passes secret-scrub (API key / password / OTP /
// card masked). Never contains key values, screen image or screen
// text, or personal files. Copy-paste only: no server, no upload,
// so Aarif sees exactly what he sends.
const { scrubSecrets } = require("./secret-scrub");

const MAX_LINES = 40;

function clean(value, max = 160) {
  return scrubSecrets(String(value ?? ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function buildReport({
  version = "",
  platform = "",
  osRelease = "",
  doctor = [],
  requests = [],
  mic = {},
  browser = "",
  mode = "",
  now = new Date(),
} = {}) {
  const lines = [
    "Punch report (Pluto ke liye)",
    `Version: ${clean(version, 30) || "unknown"}`,
    `System: ${clean(platform, 30)} ${clean(osRelease, 30)}`.trim(),
    `Time: ${now instanceof Date ? now.toISOString() : clean(now, 40)}`,
    `Mode: ${clean(mode, 20) || "drive"}`,
    `Mic: ${mic.on ? "on" : "off"}, reconnects: ${Number(mic.reconnects) || 0}`,
    `Live browser: ${clean(browser, 20) || "unknown"}`,
    "",
    "Doctor:",
  ];
  if (Array.isArray(doctor) && doctor.length)
    for (const c of doctor.slice(0, 8))
      lines.push(`- ${c?.ok ? "OK" : "FAIL"} ${clean(c?.name, 40)}: ${clean(c?.detail, 80)}`);
  else lines.push("- (doctor result nahi mila)");
  lines.push("", "Last commands:");
  const rows = Array.isArray(requests) ? requests.slice(-10) : [];
  if (rows.length)
    for (const r of rows)
      lines.push(
        `- [${clean(r?.source, 16) || "chat"}] ${clean(r?.text, 140)}` +
          (r?.outcome ? ` (${clean(r.outcome, 60)})` : ""),
      );
  else lines.push("- (koi command capture nahi)");
  lines.push("", "Note: API key/password/screen is report me nahi hai.");
  // Hard cap so the paste stays short; final scrub as a safety net.
  return scrubSecrets(lines.slice(0, MAX_LINES).join("\n"));
}

module.exports = { buildReport, MAX_LINES };
