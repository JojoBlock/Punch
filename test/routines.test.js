const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ROUTINES,
  PASTE_VAULT,
  matchRoutineCommand,
  cleanDownloads,
  findLatestFile,
  createRoutineRunner,
} = require("../app/routines");

test("routines use correct JoJo's Blocks website and targets", () => {
  assert.equal(ROUTINES.kaam.targets[0].value, "https://jojosblocks.online");
  assert.deepEqual(
    ROUTINES.kaam.targets.map((t) => t.label),
    ["JoJo's Blocks website", "Gmail", "Downloads"],
  );
  assert.deepEqual(
    ROUTINES.social.targets.map((t) => t.label),
    ["Pinterest", "Facebook"],
  );
  assert.deepEqual(
    ROUTINES.jobs.targets.map((t) => t.label),
    ["Gmail", "LinkedIn Jobs", "Naukri", "Resume"],
  );
  assert.match(PASTE_VAULT.bio, /JoJo's Blocks/);
  assert.match(PASTE_VAULT.bio, /https:\/\/jojosblocks\.online/);
  assert.doesNotMatch(PASTE_VAULT.hashtags, /india/i);
  assert.match(PASTE_VAULT["job intro"], /learning generative AI/);
});

test("Hinglish routine, vault, clean and latest commands match offline", () => {
  assert.deepEqual(matchRoutineCommand("kaam shuru karo"), {
    type: "routine",
    name: "kaam",
  });
  assert.deepEqual(matchRoutineCommand("social kholo"), {
    type: "routine",
    name: "social",
  });
  assert.deepEqual(matchRoutineCommand("jobs routine"), {
    type: "routine",
    name: "jobs",
  });
  assert.deepEqual(matchRoutineCommand("bio paste karo"), {
    type: "paste",
    key: "bio",
  });
  assert.deepEqual(matchRoutineCommand("paste hashtags"), {
    type: "paste",
    key: "hashtags",
  });
  assert.deepEqual(matchRoutineCommand("job intro paste karo"), {
    type: "paste",
    key: "job intro",
  });
  assert.deepEqual(matchRoutineCommand("downloads saaf karo"), {
    type: "clean-downloads",
  });
  assert.deepEqual(matchRoutineCommand("latest video kholo"), {
    type: "latest",
    kind: "video",
  });
  assert.deepEqual(matchRoutineCommand("nayi photo kholo"), {
    type: "latest",
    kind: "image",
  });
  assert.equal(matchRoutineCommand("hello"), null);
});

test("downloads clean is collision-safe and skips unfinished files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-downloads-"));
  fs.mkdirSync(path.join(dir, "Images"));
  fs.writeFileSync(path.join(dir, "Images", "photo.png"), "old");
  fs.writeFileSync(path.join(dir, "photo.png"), "new");
  fs.writeFileSync(path.join(dir, "clip.mp4"), "video");
  fs.writeFileSync(path.join(dir, "half.crdownload"), "partial");
  const result = cleanDownloads(dir);
  assert.equal(result.moved, 2);
  assert.equal(fs.readFileSync(path.join(dir, "Images", "photo.png"), "utf8"), "old");
  assert.equal(
    fs.readFileSync(path.join(dir, "Images", "photo (1).png"), "utf8"),
    "new",
  );
  assert.ok(fs.existsSync(path.join(dir, "Videos", "clip.mp4")));
  assert.ok(fs.existsSync(path.join(dir, "half.crdownload")));
});

test("latest file searches Downloads subfolders by modified time", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-latest-"));
  const sub = path.join(dir, "nested", "deep");
  fs.mkdirSync(sub, { recursive: true });
  const oldFile = path.join(dir, "old.pdf");
  const newFile = path.join(sub, "new.pdf");
  fs.writeFileSync(oldFile, "old");
  fs.writeFileSync(newFile, "new");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(oldFile, past, past);
  assert.equal(findLatestFile(dir, "pdf"), newFile);
});

test("runner opens routine, copies vault text and opens latest image", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-runner-"));
  const image = path.join(dir, "pic.png");
  fs.writeFileSync(image, "x");
  const opened = [];
  let clipboard = "";
  const runner = createRoutineRunner({
    openExternal: async (url) => opened.push(url),
    openPath: async (file) => {
      opened.push(file);
      return "";
    },
    downloadsDir: dir,
    documentsDir: dir,
    writeClipboard: (text) => {
      clipboard = text;
    },
    pasteText: async () => false,
    delay: async () => {},
  });
  const routine = await runner.execute(matchRoutineCommand("kaam shuru karo"));
  assert.match(routine, /Kaam routine khul gaya/);
  assert.ok(opened.includes("https://jojosblocks.online"));
  assert.ok(opened.includes(dir));
  const paste = await runner.execute(matchRoutineCommand("hashtags paste karo"));
  assert.match(paste, /clipboard me copy/);
  assert.equal(clipboard, PASTE_VAULT.hashtags);
  const latest = await runner.execute(matchRoutineCommand("latest image kholo"));
  assert.match(latest, /pic\.png/);
});
