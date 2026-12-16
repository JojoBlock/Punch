const test = require("node:test");
const assert = require("node:assert/strict");
const { playbookForWindow } = require("../app/playbooks");
const { quickWebLookup, webLookupQuery } = require("../app/web-knowledge");

test("playbook matches the front app, site before browser", () => {
  assert.match(playbookForWindow("Inbox - Gmail - Google Chrome"), /Gmail/);
  assert.match(playbookForWindow("Untitled design - Canva - Brave"), /Canva/);
  assert.match(playbookForWindow("Facebook - Google Chrome"), /Facebook/);
  assert.match(playbookForWindow("New Tab - Brave"), /Brave/);
  assert.match(playbookForWindow("New Tab - Google Chrome"), /Browser/);
  assert.equal(playbookForWindow("Calculator"), "");
  assert.equal(playbookForWindow(""), "");
});

test("web lookup query detection", () => {
  assert.equal(webLookupQuery("search python decorators"), "python decorators");
  assert.equal(webLookupQuery("what is machine learning?"), "machine learning");
  assert.equal(webLookupQuery("deep learning kya hota hai"), "deep learning");
  assert.equal(webLookupQuery("hello, kaise ho"), "");
});

test("quick web lookup returns summary, fails soft", async () => {
  const ok = async () => ({
    ok: true,
    json: async () => ({ Heading: "Python", AbstractText: "A language." }),
  });
  assert.equal(await quickWebLookup("python", ok), "Python — A language.");
  const down = async () => {
    throw Error("offline");
  };
  assert.equal(await quickWebLookup("python", down), "");
});
