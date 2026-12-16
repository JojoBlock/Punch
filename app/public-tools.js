// Zero-key public API tools. These run before cloud AI in chat, so
// everyday questions (currency, weather, dictionary, pincode, wiki)
// answer in a fraction of a second without burning Gemini quota or
// hitting 503s. Every endpoint here is free and needs no API key.
// Anything that does not match, or any network failure, returns null
// and the normal chat model answers instead — never an error bubble.

async function fetchJson(url, request = fetch) {
  const res = await request(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return res.json();
}

// Open-Meteo weather codes -> plain words.
const WEATHER_CODES = {
  0: "clear sky",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  80: "rain showers",
  81: "rain showers",
  82: "heavy rain showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with hail",
};

async function runPublicTool(input, request = fetch) {
  const clean = String(input || "").trim();
  const lower = clean.toLowerCase();
  try {
    // 1. Currency: "100 usd to inr", "50 eur in inr"
    const fx = lower.match(
      /^(\d+(?:\.\d+)?)\s*([a-z]{3})\s+(?:to|in|me|mein)\s+([a-z]{3})[?.!]*$/,
    );
    if (fx) {
      const [, amt, from, to] = fx;
      const data = await fetchJson(
        `https://api.frankfurter.app/latest?amount=${amt}` +
          `&from=${from.toUpperCase()}&to=${to.toUpperCase()}`,
        request,
      );
      const val = data?.rates?.[to.toUpperCase()];
      if (val != null)
        return `${amt} ${from.toUpperCase()} = ${val} ${to.toUpperCase()}`;
      return null;
    }

    // 2. Weather: "weather jaipur", "mausam delhi", "jaipur ka mausam"
    const wx =
      lower.match(/^(?:weather|mausam)\s+(?:in\s+|of\s+|ka\s+)?(.+?)[?.!]*$/) ||
      lower.match(/^(.+?)\s+(?:ka|ki)\s+(?:mausam|weather)[?.!]*$/);
    if (wx) {
      const city = wx[1].trim();
      const geo = await fetchJson(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`,
        request,
      );
      const place = geo?.results?.[0];
      if (!place) return `Could not find weather for "${city}".`;
      const w = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}` +
          `&longitude=${place.longitude}&current_weather=true`,
        request,
      );
      const cw = w?.current_weather;
      if (cw) {
        const sky = WEATHER_CODES[cw.weathercode];
        return (
          `${place.name}, ${place.country}: ${cw.temperature}°C` +
          (sky ? `, ${sky}` : "") +
          `, wind ${cw.windspeed} km/h.`
        );
      }
      return null;
    }

    // 3. Dictionary: "meaning of resilient", "define resilient"
    const dict = lower.match(
      /^(?:meaning|define|matlab)(?:\s+of)?\s+([a-z][a-z-]*)\??$/,
    );
    if (dict) {
      const d = await fetchJson(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(dict[1])}`,
        request,
      );
      const meaning = d?.[0]?.meanings?.[0];
      const def = meaning?.definitions?.[0]?.definition;
      if (def)
        return (
          `${dict[1]}` +
          (meaning.partOfSpeech ? ` (${meaning.partOfSpeech})` : "") +
          `: ${def}`
        );
      return null;
    }

    // 4. India pincode: "pincode 343001", "pin code 110001"
    const pin = lower.match(/^pin\s?code\s+(\d{6})[?.!]*$/);
    if (pin) {
      const p = await fetchJson(
        `https://api.postalpincode.in/pincode/${pin[1]}`,
        request,
      );
      const po = p?.[0]?.PostOffice?.[0];
      if (po) return `${pin[1]}: ${po.Name}, ${po.District}, ${po.State}`;
      return `Pincode ${pin[1]} nahi mila.`;
    }

    // 5. Wikipedia: "wiki python", "wikipedia india"
    const wiki = lower.match(/^(?:wiki|wikipedia)\s+(.+?)[?.!]*$/);
    if (wiki) {
      const title = wiki[1].trim().replace(/\s+/g, "_");
      const w = await fetchJson(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        request,
      );
      if (w?.extract) return `${w.title}: ${w.extract.slice(0, 450)}`;
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

module.exports = { runPublicTool, fetchJson };
