const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  cleanSearchQuery,
  browserFromTitle,
  pickBrowser,
  searchUrl,
} = require("../app/browser-search");
const { local } = require("../app/commands");
const { matchHinglish } = require("../app/habit-ml");

test("hindi search verbs are stripped, query stays exact", () => {
  assert.equal(cleanSearchQuery("search kro live news"), "live news");
  assert.equal(cleanSearchQuery("search karo live news"), "live news");
  assert.equal(cleanSearchQuery("live news search karo"), "live news");
  assert.equal(cleanSearchQuery("live news search kro"), "live news");
  assert.equal(cleanSearchQuery("google kar do pizza menu"), "pizza menu");
  assert.equal(cleanSearchQuery("search live news"), "live news");
  assert.equal(cleanSearchQuery("kro live news"), "live news");
  assert.equal(
    searchUrl(cleanSearchQuery("search kro live news")),
    "https://www.google.com/search?q=live%20news",
  );
});

test("local command: search kro live news -> search live news", () => {
  for (const input of [
    "search kro live news",
    "search karo live news",
    "live news search karo",
    "live news search kro",
  ])
    assert.deepEqual(local(input, "en", "win32"), {
      action: "offline",
      text: "search live news",
    }, input);
  assert.equal(matchHinglish("search kro live news"), "search live news");
  assert.equal(matchHinglish("live news search kro"), "search live news");
});

test("search stays in the live browser, Brave never becomes Edge", () => {
  assert.equal(browserFromTitle("Live News - Brave"), "brave");
  assert.equal(browserFromTitle("YouTube - Google Chrome"), "chrome");
  assert.equal(browserFromTitle("News - Microsoft Edge"), "edge");
  // Live in Brave wins even if Edge is the Windows default / requested.
  assert.equal(pickBrowser({ title: "x - Brave", requested: "edge" }), "brave");
  assert.equal(pickBrowser({ title: "Notepad", requested: "brave" }), "brave");
  assert.equal(pickBrowser({ title: "Notepad", requested: "" }), "");
});

test("mic keep-alive: no auto-off while voice on, auto reconnect", () => {
  const main = fs.readFileSync(path.join(__dirname, "../app/main.js"), "utf8");
  const bar = fs.readFileSync(path.join(__dirname, "../app/bar.js"), "utf8");
  // finish() clears idle timer and only auto-offs when voice is off.
  assert.match(main, /clearTimeout\(idleTimer\);\s*\n\s*if \(!voice\)/);
  assert.match(main, /if \(voice\) return; \/\/ voice restarted meanwhile/);
  // Transient drop schedules reconnect instead of asking to press mic.
  assert.match(main, /scheduleMicReconnect\(\)/);
  assert.doesNotMatch(main, /mic dabakar dobara boliye/);
  // Mic/display track end restarts, never sends stop.
  assert.match(bar, /stream === mic && voice\) restartVoice\(\)/);
  assert.doesNotMatch(bar, /onended = \(\) => \{\s*\n\s*if \(stream === mic\) sky\.send\("stop"\)/);
  assert.doesNotMatch(bar, /if \(s === display\) sky\.send\("stop"\)/);
  assert.match(bar, /case "restartVoice":/);
});
