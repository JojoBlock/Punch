// Built-in Knowledge Pack: small .md skill files in app/knowledge/.
// Only the files matching the question load into the prompt, so chat
// stays fast on slow internet and the .exe grows by only a few KB.
const fs = require("node:fs");
const path = require("node:path");

let cache = null;

function knowledgeFiles(knowledgeDir) {
  if (cache && cache.dir === knowledgeDir) return cache.files;
  let files = [];
  try {
    files = fs
      .readdirSync(knowledgeDir)
      .filter((file) => /\.(md|txt|json)$/i.test(file))
      .map((file) => {
        const content = fs.readFileSync(
          path.join(knowledgeDir, file),
          "utf8",
        );
        return { file, content, lower: (file + " " + content).toLowerCase() };
      });
  } catch {
    files = [];
  }
  cache = { dir: knowledgeDir, files };
  return files;
}

function loadRelevantKnowledge(
  query,
  knowledgeDir = path.join(__dirname, "knowledge"),
) {
  const words = String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((word) => word.length >= 3);
  if (!words.length) return "";
  const hits = [];
  for (const entry of knowledgeFiles(knowledgeDir)) {
    let score = 0;
    for (const word of words) {
      // Filename matches count double: "python" should pull the
      // python file even if another file mentions it once.
      if (entry.file.toLowerCase().includes(word)) score += 2;
      else if (entry.lower.includes(word)) score += 1;
    }
    if (score > 0) hits.push({ ...entry, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits
    .slice(0, 2)
    .map((hit) => `[Skill: ${hit.file}]\n${hit.content.slice(0, 1500)}`)
    .join("\n\n");
}

module.exports = { loadRelevantKnowledge };
