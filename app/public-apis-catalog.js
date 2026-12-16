// Public APIs catalog: downloads the public-apis/public-apis list
// (1,900+ APIs) once and caches it in userData, so Punch can search
// zero-key (Auth: No) APIs offline anytime — "free weather api" in
// chat answers from the local cache with no network call at all.
const fs = require("fs");
const path = require("path");

const README_URL =
  "https://raw.githubusercontent.com/public-apis/public-apis/master/README.md";

function cacheFileFor(userDataDir) {
  return path.join(userDataDir, "public-apis-cache.json");
}

// Parse the README tables: "### Category" headings, then rows like
// | [Name](url) | Description | `apiKey` | Yes | Yes |
function parsePublicApisMarkdown(md) {
  const entries = [];
  let category = "General";
  for (const line of String(md || "").split("\n")) {
    const h = line.match(/^###\s+(.+)$/);
    if (h) {
      category = h[1].trim();
      continue;
    }
    if (!line.startsWith("|")) continue;
    const cols = line
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    if (cols.length < 4 || cols[0] === "API" || cols[0].startsWith("---"))
      continue;
    const m = cols[0].match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!m) continue;
    entries.push({
      category,
      name: m[1],
      url: m[2],
      desc: cols[1],
      // Auth cell looks like `apiKey`, `OAuth`, or No.
      auth: cols[2].replace(/`/g, "").trim(),
    });
  }
  return entries;
}

async function syncPublicApis(userDataDir, request = fetch) {
  const res = await request(README_URL, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw Error(`Failed to fetch public-apis (${res.status})`);
  const entries = parsePublicApisMarkdown(await res.text());
  if (!entries.length) throw Error("Public APIs list khaali aayi, dobara try karo.");
  // Atomic write: a crash mid-sync never corrupts the old cache.
  const cacheFile = cacheFileFor(userDataDir);
  const tmp = cacheFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(entries), { mode: 0o600 });
  fs.renameSync(tmp, cacheFile);
  return entries.length;
}

function loadCatalog(userDataDir) {
  try {
    const entries = JSON.parse(
      fs.readFileSync(cacheFileFor(userDataDir), "utf8"),
    );
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function searchPublicApis(
  userDataDir,
  query,
  { onlyNoAuth = true, limit = 8 } = {},
) {
  const entries = loadCatalog(userDataDir);
  const words = String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!words.length) return [];
  return entries
    .filter((e) => {
      if (onlyNoAuth && String(e.auth || "").toLowerCase() !== "no")
        return false;
      const hay = `${e.category} ${e.name} ${e.desc}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .slice(0, limit);
}

module.exports = {
  parsePublicApisMarkdown,
  syncPublicApis,
  searchPublicApis,
  loadCatalog,
};
