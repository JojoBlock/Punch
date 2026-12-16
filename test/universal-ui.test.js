const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  getActiveUiMap,
  createSkillLearner,
  deriveAppKey,
  parseSkillTeaching,
  universalUiContext,
} = require("../app/universal-ui");

test("deriveAppKey takes the app name from a window title", () => {
  assert.equal(deriveAppKey("Untitled design - Canva"), "canva");
  assert.equal(deriveAppKey("Inbox (3) - Gmail"), "gmail");
  assert.equal(deriveAppKey(""), "");
  assert.equal(deriveAppKey("Punch"), "");
});

test("parseSkillTeaching only matches explicit teaching", () => {
  assert.equal(
    parseSkillTeaching("seekho: Templates left side me hai"),
    "Templates left side me hai",
  );
  assert.equal(parseSkillTeaching("yaad rakho: pehle save karo"), "pehle save karo");
  assert.equal(parseSkillTeaching("learn: use Ctrl+S"), "use Ctrl+S");
  assert.equal(parseSkillTeaching("open chrome"), "");
  assert.equal(parseSkillTeaching("hello"), "");
});

test("skill learner persists per app and matches by window title", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-skills-"));
  const learner = createSkillLearner(dir);
  assert.equal(learner.learnAppSkill("canva", "Templates left me hai"), true);
  assert.equal(learner.learnAppSkill("canva", "Templates left me hai"), true);
  assert.equal(learner.learnAppSkill("general", "Hamesha save karo"), true);
  assert.equal(learner.learnAppSkill("", "x"), false);
  const reopened = createSkillLearner(dir);
  const forCanva = reopened.getLearnedForWindow("Design - Canva");
  assert.match(forCanva, /Templates left me hai/);
  assert.match(forCanva, /Hamesha save karo/);
  assert.equal((forCanva.match(/Templates/g) || []).length, 1);
  assert.doesNotMatch(reopened.getLearnedForWindow("Inbox - Gmail"), /Templates/);
});

test("universalUiContext carries learned tips and coordinates", () => {
  const ctx = universalUiContext({
    windowTitle: "Design - Canva",
    uiMap: "Button|Templates|120,340",
    learned: "Templates left me hai",
  });
  assert.match(ctx, /Templates left me hai/);
  assert.match(ctx, /Button\|Templates\|120,340/);
  assert.equal(universalUiContext({}), "");
});

test("getActiveUiMap is empty off Windows", async () => {
  if (process.platform !== "win32") assert.equal(await getActiveUiMap(100), "");
});
