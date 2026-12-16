// Free live web knowledge lookup, no paid search API or extra key.
// DuckDuckGo's instant-answer API returns a short summary for many
// software/library/topic questions; anything else returns "" and the
// chat model answers from its own knowledge as before.
async function quickWebLookup(query, request = fetch) {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(
      query,
    )}&format=json&no_html=1&skip_disambig=1`;
    const res = await request(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return "";
    const data = await res.json();
    const parts = [data.Heading, data.AbstractText]
      .filter(Boolean)
      .join(" — ");
    return parts.slice(0, 800);
  } catch {
    return "";
  }
}

// "search X", "what is X", "X kya hota hai" style questions get a
// live summary in the chat context. Returns the lookup query, or ""
// for ordinary chat so no network call is made.
function webLookupQuery(text) {
  const clean = String(text || "").trim();
  const match =
    clean.match(/^(?:search|google|lookup|look up)\s+(.+)$/i) ||
    clean.match(/^what (?:is|are)\s+(.+?)\??$/i) ||
    clean.match(/^(.+?)\s+kya (?:hota hai|hai|hoti hai)\??$/i);
  return match ? match[1].trim() : "";
}

module.exports = { quickWebLookup, webLookupQuery };
