const test = require("node:test");
const assert = require("node:assert/strict");
const { loadRelevantKnowledge } = require("../app/knowledge-loader");

test("python question loads the python skill file", () => {
  const out = loadRelevantKnowledge("python me pandas se csv kaise padhu");
  assert.match(out, /\[Skill: python-ml-dl\.md\]/);
});

test("pinterest question loads jojos-blocks skill, Tier-1", () => {
  const out = loadRelevantKnowledge("pinterest pin ke liye hashtags batao");
  assert.match(out, /\[Skill: jojos-blocks\.md\]/);
  assert.match(out, /Tier-1/);
});

test("unrelated or empty query loads nothing heavy", () => {
  assert.equal(loadRelevantKnowledge(""), "");
  assert.equal(loadRelevantKnowledge("xyzzy plugh"), "");
});

test("at most two skill files, each capped", () => {
  const out = loadRelevantKnowledge(
    "python api windows chrome pinterest gemini github canva",
  );
  assert.ok((out.match(/\[Skill:/g) || []).length <= 2);
  assert.ok(out.length <= 3200);
});
