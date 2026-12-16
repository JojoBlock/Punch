// Offline routines, paste vault and Downloads helpers.
// These run locally before any cloud/API model is consulted.
const fs = require("node:fs");
const path = require("node:path");

const WEBSITE = "https://jojosblocks.online";

const ROUTINES = {
  kaam: {
    label: "Kaam",
    targets: [
      { type: "url", label: "JoJo's Blocks website", value: WEBSITE },
      { type: "url", label: "Gmail", value: "https://mail.google.com/" },
      { type: "folder", label: "Downloads", value: "downloads" },
    ],
  },
  social: {
    label: "Social",
    targets: [
      {
        type: "url",
        label: "Pinterest",
        value: "https://www.pinterest.com/JoJosBlocks/",
      },
      { type: "url", label: "Facebook", value: "https://www.facebook.com/" },
    ],
  },
  jobs: {
    label: "Jobs",
    targets: [
      { type: "url", label: "Gmail", value: "https://mail.google.com/" },
      { type: "url", label: "LinkedIn Jobs", value: "https://www.linkedin.com/jobs/" },
      { type: "url", label: "Naukri", value: "https://www.naukri.com/" },
      { type: "resume", label: "Resume" },
    ],
  },
};

// Ready-to-paste text. Hashtags stay global/Tier-1; no India targeting.
const PASTE_VAULT = {
  bio: [
    "Aarif | AI Vibe Coder | Python | Machine Learning | AI Tools Developer",
    "Founder, JoJo's Blocks, an ever-growing creative publishing and digital reset platform.",
    WEBSITE,
  ].join("\n"),
  hashtags:
    "#AITools #MachineLearning #Python #DigitalProducts #CreativeTools #OnlineLearning #Productivity #AICommunity",
  "job intro": [
    "Hi, I am Areef. I build AI tools and websites with Python, machine learning basics, and AI-assisted development.",
    `I founded JoJo's Blocks (${WEBSITE}), where I create digital products and practical AI tools.`,
    "I am currently learning generative AI and looking for a remote AI internship or AI tools role where I can contribute and grow.",
  ].join(" "),
};

const FILE_KINDS = {
  video: new Set([
    ".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".wmv", ".flv",
  ]),
  pdf: new Set([".pdf"]),
  image: new Set([
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".avif",
    ".heic", ".tif", ".tiff",
  ]),
};

const CATEGORIES = [
  ["Images", FILE_KINDS.image],
  ["Videos", FILE_KINDS.video],
  ["PDFs", FILE_KINDS.pdf],
  [
    "Documents",
    new Set([
      ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".md",
      ".rtf", ".odt", ".ods", ".odp", ".csv",
    ]),
  ],
  ["Audio", new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"])],
  ["Archives", new Set([".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"])],
  ["Installers", new Set([".exe", ".msi", ".dmg", ".pkg", ".appimage", ".deb", ".rpm"])],
];
const SKIP_EXTENSIONS = new Set([".crdownload", ".part", ".tmp", ".download"]);

function normalize(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/^(?:hey[,!]?\s+)?(?:punch|tata)\b[,!:.]?\s*/i, "")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Returns a routine/vault/downloads/latest command, or null when unsure.
function matchRoutineCommand(input) {
  const text = normalize(input);
  if (!text) return null;

  const paste =
    /^(?:paste|copy)(?: karo| kar do)? (bio|hashtags?|job intro|intro)$/.exec(text) ||
    /^(bio|hashtags?|job intro|intro) (?:paste|copy)(?: karo| kar do)?$/.exec(text);
  if (paste) {
    const key = paste[1].startsWith("hashtag")
      ? "hashtags"
      : paste[1] === "intro"
        ? "job intro"
        : paste[1];
    return { type: "paste", key };
  }

  if (
    /^(?:downloads? (?:saaf|clean|organize|organise)(?: karo| kar do)?|(?:saaf|clean|organize|organise) downloads?(?: karo| kar do)?)$/.test(
      text,
    )
  )
    return { type: "clean-downloads" };

  const latest =
    /^(?:latest|newest|recent|naya|nayi|naye|last) (video|pdf|image|photo|picture)(?: file)? (?:kholo|open karo|open|dikhao)$/.exec(
      text,
    ) ||
    /^(?:kholo|open karo|open) (?:latest|newest|recent|naya|nayi|naye|last) (video|pdf|image|photo|picture)(?: file)?$/.exec(
      text,
    ) ||
    /^(video|pdf|image|photo|picture) (?:latest|newest|recent) (?:kholo|open karo|open)$/.exec(
      text,
    );
  if (latest) {
    const kind = ["photo", "picture"].includes(latest[1])
      ? "image"
      : latest[1];
    return { type: "latest", kind };
  }

  const routinePatterns = [
    [
      "kaam",
      /^(?:kaam|work|office)(?: routine)? (?:shuru karo|start karo|start|kholo|open karo|open|chalao)$|^(?:kaam|work|office) routine$|^(?:mera )?kaam kholo$/,
    ],
    [
      "social",
      /^social(?: media)?(?: routine)? (?:shuru karo|start karo|start|kholo|open karo|open|chalao)$|^social(?: media)? routine$/,
    ],
    [
      "jobs",
      /^(?:jobs?|naukri)(?: routine)? (?:shuru karo|start karo|start|kholo|open karo|open|chalao)$|^(?:jobs?|naukri) routine$/,
    ],
  ];
  for (const [name, pattern] of routinePatterns)
    if (pattern.test(text)) return { type: "routine", name };

  return null;
}

function categoryFor(file) {
  const ext = path.extname(file).toLowerCase();
  for (const [category, extensions] of CATEGORIES)
    if (extensions.has(ext)) return category;
  return "Others";
}

// "photo.png" -> "photo (1).png" -> "photo (2).png" ... never overwrites.
function collisionSafePath(destination) {
  if (!fs.existsSync(destination)) return destination;
  const dir = path.dirname(destination);
  const ext = path.extname(destination);
  const base = path.basename(destination, ext);
  for (let n = 1; ; n++) {
    const candidate = path.join(dir, `${base} (${n})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
}

// Organise top-level Downloads files into category folders. Folders,
// hidden files and unfinished browser downloads are left alone.
function cleanDownloads(downloadsDir) {
  const result = { moved: 0, skipped: 0, byCategory: {} };
  let entries;
  try {
    entries = fs.readdirSync(downloadsDir, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      entry.name.startsWith(".") ||
      entry.name.toLowerCase() === "desktop.ini" ||
      SKIP_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
    ) {
      result.skipped++;
      continue;
    }
    const category = categoryFor(entry.name);
    const folder = path.join(downloadsDir, category);
    fs.mkdirSync(folder, { recursive: true });
    const destination = collisionSafePath(path.join(folder, entry.name));
    fs.renameSync(path.join(downloadsDir, entry.name), destination);
    result.moved++;
    result.byCategory[category] = (result.byCategory[category] || 0) + 1;
  }
  return result;
}

function walkFiles(dir, depth, out) {
  if (depth < 0) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, depth - 1, out);
    else if (entry.isFile()) out.push(full);
  }
}

function newest(files) {
  let best = null;
  for (const file of files) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!best || stat.mtimeMs > best.mtimeMs)
      best = { file, mtimeMs: stat.mtimeMs };
  }
  return best?.file || null;
}

// Newest video/pdf/image in Downloads, including all subfolders.
function findLatestFile(downloadsDir, kind) {
  const extensions = FILE_KINDS[kind];
  if (!extensions) return null;
  const files = [];
  walkFiles(downloadsDir, 8, files);
  return newest(
    files.filter((file) => extensions.has(path.extname(file).toLowerCase())),
  );
}

// Newest resume/CV in Downloads or Documents, including subfolders.
function findResumeFile(dirs) {
  const files = [];
  for (const dir of dirs.filter(Boolean)) walkFiles(dir, 6, files);
  return newest(
    files.filter(
      (file) =>
        /(resume|cv)/i.test(path.basename(file)) &&
        [".pdf", ".doc", ".docx"].includes(path.extname(file).toLowerCase()),
    ),
  );
}

function createRoutineRunner({
  openExternal,
  openPath,
  downloadsDir,
  documentsDir,
  writeClipboard,
  pasteText,
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  async function openTarget(target) {
    if (target.type === "url") {
      await openExternal(target.value);
      return true;
    }
    if (target.type === "folder") {
      const error = await openPath(downloadsDir);
      return !error;
    }
    if (target.type === "resume") {
      const resume = findResumeFile([downloadsDir, documentsDir]);
      if (!resume) return false;
      const error = await openPath(resume);
      return !error;
    }
    return false;
  }

  async function execute(match) {
    if (!match) return null;

    if (match.type === "routine") {
      const routine = ROUTINES[match.name];
      const opened = [];
      const failed = [];
      for (const target of routine.targets) {
        try {
          (await openTarget(target)) ? opened.push(target.label) : failed.push(target.label);
        } catch {
          failed.push(target.label);
        }
        await delay(250);
      }
      let message = `${routine.label} routine khul gaya: ${opened.join(", ")}.`;
      if (failed.length)
        message += ` Ye nahi khula: ${failed.join(", ")}.` +
          (failed.includes("Resume")
            ? " Downloads ya Documents me resume file rakho, fir khulega."
            : "");
      return message;
    }

    if (match.type === "paste") {
      const text = PASTE_VAULT[match.key];
      writeClipboard(text);
      const pasted = pasteText ? await pasteText().catch(() => false) : false;
      return pasted
        ? `${match.key} paste ho gaya.`
        : `${match.key} clipboard me copy ho gaya. Jahan chahiye wahan Ctrl+V dabao.`;
    }

    if (match.type === "clean-downloads") {
      const { moved, byCategory } = cleanDownloads(downloadsDir);
      if (!moved) return "Downloads pehle se saaf hai. Koi file move nahi hui.";
      const detail = Object.entries(byCategory)
        .map(([category, count]) => `${category} ${count}`)
        .join(", ");
      return `Downloads saaf ho gaya. ${moved} file${moved === 1 ? "" : "s"} move hui: ${detail}.`;
    }

    if (match.type === "latest") {
      const file = findLatestFile(downloadsDir, match.kind);
      if (!file)
        return `Downloads me koi ${match.kind} file nahi mili.`;
      const error = await openPath(file);
      if (error) return `Latest ${match.kind} nahi khula: ${path.basename(file)}`;
      return `Latest ${match.kind} khul gaya: ${path.basename(file)}`;
    }

    return null;
  }

  return { execute };
}

module.exports = {
  WEBSITE,
  ROUTINES,
  PASTE_VAULT,
  matchRoutineCommand,
  categoryFor,
  collisionSafePath,
  cleanDownloads,
  findLatestFile,
  findResumeFile,
  createRoutineRunner,
};
