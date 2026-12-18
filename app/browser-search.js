// Browser-aware web search + Hinglish search-command parsing.
//
// Two live bugs this fixes:
// 1. "search kro live news" searched for "kro live news" — the Hindi
//    verb (kro/karo/kar do) is part of the command, not the query.
// 2. Search opened Microsoft Edge (the Windows default) even while
//    the user was live in Brave — search must stay in the browser
//    the user is actually using.

// Strip Hindi/English command verbs around a search query so only
// the real query remains: "search kro live news" -> "live news",
// "live news search karo" -> "live news".
function cleanSearchQuery(raw) {
  let q = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ");
  // Leading verb forms: "search kro X", "google karo X",
  // "search kar do X", "kro search X", plain "search X".
  q = q.replace(
    /^(?:search|google|lookup|look up)\s+(?:kro|karo|kar do|karna|please)\s+/,
    "",
  );
  q = q.replace(/^(?:kro|karo|kar do)\s+(?:search|google)\s+/, "");
  q = q.replace(/^(?:search|google|lookup|look up)\s+/, "");
  // Trailing verb forms: "X search karo", "X google kro",
  // "X search kar do", "X ko search karo".
  q = q.replace(/\s+(?:ko\s+)?(?:search|google)\s+(?:kro|karo|kar do|karna)$/, "");
  q = q.replace(/\s+(?:search|google)$/, "");
  // A leftover leading verb alone ("kro live news" from a model step).
  q = q.replace(/^(?:kro|karo|kar do)\s+/, "");
  return q.trim();
}

// Which browser is in front, from the active window title.
// Returns "brave" | "chrome" | "edge" | "firefox" | "" (unknown).
function browserFromTitle(title) {
  const t = String(title || "").toLowerCase();
  if (/\bbrave\b/.test(t)) return "brave";
  if (/google chrome|\bchrome\b/.test(t)) return "chrome";
  if (/microsoft edge|\bmsedge\b|\bedge\b/.test(t)) return "edge";
  if (/\bfirefox\b/.test(t)) return "firefox";
  return "";
}

// Pick the browser a search must open in: the one live in front of
// the user wins, then the browser they last asked Punch to open,
// then "" meaning fall back to the system default browser.
function pickBrowser({ title = "", requested = "" } = {}) {
  return browserFromTitle(title) || requested || "";
}

function searchUrl(query) {
  return "https://www.google.com/search?q=" + encodeURIComponent(query);
}

module.exports = { cleanSearchQuery, browserFromTitle, pickBrowser, searchUrl };
