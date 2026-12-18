const test = require("node:test");
const assert = require("node:assert/strict");
const { FrameRing } = require("../app/frame-ring");
const { local, asSteps, validate } = require("../app/commands");
const { readWords, ocrCacheRing } = require("../app/pointing");

test("OCR cache reuses result for identical frame, evicts oldest", () => {
  const ring = new FrameRing(2);
  const a = "a".repeat(300);
  assert.equal(ring.getCachedOcr(a), null);
  ring.setCachedOcr(a, { words: [1] });
  assert.deepEqual(ring.getCachedOcr(a), { words: [1] });
  ring.setCachedOcr("b".repeat(300), { words: [2] });
  ring.setCachedOcr("c".repeat(300), { words: [3] });
  assert.equal(ring.getCachedOcr(a), null);
  ring.clear();
  assert.equal(ring.getCachedOcr("c".repeat(300)), null);
});

test("readWords returns cached OCR without running tesseract", async () => {
  const frame = "data:image/jpeg;base64," + "x".repeat(300);
  ocrCacheRing.setCachedOcr(frame, { words: [], width: 10, height: 10 });
  assert.deepEqual(await readWords(frame), { words: [], width: 10, height: 10 });
  ocrCacheRing.clear();
});

test("find then type is a local press+type batch, quoted or spoken", () => {
  assert.deepEqual(local('find then type "Sunset Ridge"'), [
    { action: "press", text: "primary+f" },
    { action: "type", text: "Sunset Ridge" },
  ]);
  assert.deepEqual(local("find type Sunset Ridge"), [
    { action: "press", text: "primary+f" },
    { action: "type", text: "Sunset Ridge" },
  ]);
  assert.deepEqual(validate(asSteps(local("Punch, find then type hello"))), [
    { action: "press", text: "primary+f" },
    { action: "type", text: "hello" },
  ]);
  // Existing single-step commands unchanged.
  assert.deepEqual(asSteps(local("click")), [{ action: "click" }]);
});
