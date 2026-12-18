// Local reminders + morning brief (OpenUltron pattern). Reminders are
// stored only on this laptop (userData/reminders.json); a 20s timer in
// main.js fires a desktop notification + bar status when one is due.
// "remind me in 10 minutes to drink water"
// "10 minute baad yaad dilana paani peena"
// "reminders" lists, "reminder cancel karo" clears all.
const fs = require("node:fs");
const path = require("node:path");

const UNITS = {
  second: 1000, seconds: 1000, sec: 1000,
  minute: 60000, minutes: 60000, min: 60000,
  hour: 3600000, hours: 3600000, ghanta: 3600000, ghante: 3600000,
};

function parseReminder(input) {
  const text = String(input || "").trim();
  let m = text.match(
    /^remind(?:er)?\s+(?:me\s+)?in\s+(\d+)\s*(seconds?|sec|minutes?|min|hours?)\s+(?:to\s+)?(.+)$/i,
  );
  if (!m)
    m = text.match(
      /^(\d+)\s*(seconds?|sec|minutes?|min|hours?|ghante?)\s+(?:baad|bad)\s+(?:yaad\s+dilana|reminder)\s+(.+)$/i,
    );
  if (!m) return null;
  const ms = Number(m[1]) * (UNITS[m[2].toLowerCase()] || 60000);
  const what = m[3].trim().replace(/[.!]+$/, "");
  if (!what || ms <= 0 || ms > 7 * 24 * 3600000) return null;
  return { delayMs: ms, text: what };
}

// Message vs ring triage (Twring pattern): urgent or call-related
// reminders ring (loud notification + call icon); routine ones arrive
// as a quiet message. Explicit words win: "ring karo ..." forces ring,
// "message karna ..." forces message.
const RING_WORDS = /\b(call|phone|ring|urgent|asap|emergency|turant|jaldi|meeting|deadline)\b/i;
function triageReminder(text) {
  const t = String(text || "");
  if (/^\s*(message|msg)\b/i.test(t)) return "message";
  if (/^\s*(ring|call)\b/i.test(t) || RING_WORDS.test(t)) return "ring";
  return "message";
}

function createReminderStore(dir, now = () => Date.now()) {
  const file = path.join(dir, "reminders.json");
  let items = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(parsed)) items = parsed.filter((r) => r && r.at > now());
  } catch {}
  const save = () => {
    try {
      const tmp = file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(items), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {}
  };
  return {
    add(delayMs, text) {
      const item = { at: now() + delayMs, text: String(text).slice(0, 200), channel: triageReminder(text) };
      items.push(item);
      items.sort((a, b) => a.at - b.at);
      save();
      return item;
    },
    list: () => [...items],
    clear() {
      const n = items.length;
      items = [];
      save();
      return n;
    },
    // Returns reminders that just became due (and removes them).
    due() {
      const t = now();
      const ready = items.filter((r) => r.at <= t);
      if (ready.length) {
        items = items.filter((r) => r.at > t);
        save();
      }
      return ready;
    },
  };
}

function formatWhen(at, now = Date.now()) {
  const mins = Math.max(0, Math.round((at - now) / 60000));
  if (mins < 1) return "abhi";
  if (mins < 60) return `${mins} minute me`;
  const h = Math.floor(mins / 60);
  return h === 1 ? "1 ghante me" : `${h} ghante me`;
}

module.exports = { parseReminder, createReminderStore, formatWhen, triageReminder };
