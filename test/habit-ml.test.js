const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHabitML, matchHinglish } = require("../app/habit-ml");
const { local, validate } = require("../app/commands");
const chatBackend = require("../app/chat-backend");

test("Hinglish intents map offline, no API needed", () => {
  assert.equal(matchHinglish("chrome kholo"), "open chrome");
  assert.equal(matchHinglish("awaz badhao"), "volume up");
  assert.equal(matchHinglish("awaz kam karo"), "volume down");
  assert.equal(matchHinglish("awaz band karo"), "mute");
  assert.equal(matchHinglish("screenshot lo"), "screenshot");
  assert.equal(matchHinglish("downloads kholo"), "open downloads");
  assert.equal(matchHinglish("chrome band karo"), "close chrome");
  assert.equal(matchHinglish("copy karo"), "copy");
  assert.equal(matchHinglish("niche scroll karo"), "scroll down");
  assert.equal(matchHinglish("hello"), null);
});

test("local() runs Hinglish and offline commands directly", () => {
  assert.deepEqual(local("chrome kholo", "auto", "win32"), {
    action: "open",
    text: "chrome",
  });
  assert.deepEqual(local("awaz badhao", "auto", "win32"), {
    action: "offline",
    text: "volume up",
  });
  assert.deepEqual(local("chrome band karo", "auto", "win32"), {
    action: "offline",
    text: "close chrome",
  });
  for (const input of ["volume up", "mute", "find resume", "search punch"])
    validate([local(input, "auto", "win32")]);
  assert.throws(
    () => validate([{ action: "offline", text: "close x; rm -rf" }]),
    /Unsupported offline/,
  );
});

test("habits and aliases persist in userData", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-habits-"));
  const ml = createHabitML(dir);
  ml.record("open chrome");
  ml.record("open chrome");
  ml.learnAlias("mera browser", "open chrome");
  const again = createHabitML(dir);
  assert.equal(again.matchHinglish("mera browser"), "open chrome");
  assert.deepEqual(again.topHabits(1), [{ cmd: "open chrome", count: 2 }]);
});

test("chat falls back to local Ollama, then friendly offline message", async () => {
  const route = chatBackend.route("gemini", () => "", {}, "");
  assert.equal(route.provider, "ollama");
  assert.equal(route.model, "qwen2.5:1.5b");
  assert.match(route.url, /127\.0\.0\.1:11434/);
  const reply = await chatBackend.chat(
    [{ role: "user", content: "hello" }],
    route,
    () => {},
    async () => {
      throw new TypeError("fetch failed");
    },
  );
  assert.match(reply, /Offline commands/);
});
