const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runPublicTool } = require("../app/public-tools");
const {
  parsePublicApisMarkdown,
  syncPublicApis,
  searchPublicApis,
} = require("../app/public-apis-catalog");

// Fake fetch: answers by URL substring, no network in tests.
function fakeFetch(routes) {
  return async (url) => {
    for (const [needle, body] of Object.entries(routes)) {
      if (String(url).includes(needle))
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => String(body),
        };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test("currency converts via Frankfurter, zero key", async () => {
  const reply = await runPublicTool(
    "100 usd to inr",
    fakeFetch({ "frankfurter.app": { rates: { INR: 8450.5 } } }),
  );
  assert.equal(reply, "100 USD = 8450.5 INR");
});

test("weather in Hinglish via Open-Meteo", async () => {
  const reply = await runPublicTool(
    "jaipur ka mausam",
    fakeFetch({
      "geocoding-api": {
        results: [
          { name: "Jaipur", country: "India", latitude: 26.9, longitude: 75.8 },
        ],
      },
      "api.open-meteo.com": {
        current_weather: { temperature: 31, windspeed: 9, weathercode: 0 },
      },
    }),
  );
  assert.match(reply, /Jaipur, India: 31°C, clear sky, wind 9 km\/h/);
});

test("dictionary, pincode and wiki answer directly", async () => {
  const request = fakeFetch({
    dictionaryapi: [
      {
        meanings: [
          {
            partOfSpeech: "adjective",
            definitions: [{ definition: "Able to recover quickly." }],
          },
        ],
      },
    ],
    postalpincode: [
      {
        PostOffice: [
          { Name: "Jalore", District: "Jalore", State: "Rajasthan" },
        ],
      },
    ],
    "wikipedia.org": { title: "Python", extract: "A programming language." },
  });
  assert.match(
    await runPublicTool("meaning of resilient", request),
    /resilient \(adjective\): Able to recover/,
  );
  assert.equal(
    await runPublicTool("pincode 343001", request),
    "343001: Jalore, Jalore, Rajasthan",
  );
  assert.match(await runPublicTool("wiki python", request), /Python: A programming/);
});

test("ordinary chat and network failure fall through to AI (null)", async () => {
  assert.equal(await runPublicTool("aaj kya kaam karein"), null);
  assert.equal(
    await runPublicTool("100 usd to inr", async () => {
      throw Error("offline");
    }),
    null,
  );
});

const SAMPLE_MD = [
  "### Weather",
  "| API | Description | Auth | HTTPS | CORS |",
  "|---|---|---|---|---|",
  "| [Open-Meteo](https://open-meteo.com) | Weather forecast | No | Yes | Yes |",
  "| [SecretWeather](https://example.com) | Needs a key | `apiKey` | Yes | No |",
  "### Currency",
  "| [Frankfurter](https://frankfurter.app) | Currency rates | No | Yes | Yes |",
].join("\n");

test("catalog parses, syncs to cache and searches no-auth only", async () => {
  const entries = parsePublicApisMarkdown(SAMPLE_MD);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].category, "Weather");
  assert.equal(entries[1].auth, "apiKey");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "punch-apis-"));
  const count = await syncPublicApis(dir, fakeFetch({ "README.md": SAMPLE_MD }));
  assert.equal(count, 3);
  const hits = searchPublicApis(dir, "weather");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, "Open-Meteo");
  assert.equal(searchPublicApis(dir, "currency")[0].name, "Frankfurter");
  assert.deepEqual(searchPublicApis(dir, "xyzzy"), []);
});
