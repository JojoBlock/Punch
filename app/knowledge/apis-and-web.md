# APIs and Web

## REST API basics
- GET reads, POST creates, PUT/PATCH updates, DELETE removes. Headers: Content-Type application/json, Authorization Bearer <key>.
- Status: 200 ok, 400 bad request, 401 bad key, 403 no access, 404 not found/model retired, 429 rate limit, 503 server busy. On 429/503 wait and retry or switch model, never spam.
- JSON: parse response, check fields exist before using, show real error text to Aarif simply.
- Never put API keys in chat, code files, GitHub, or URLs shared publicly. Keys live only in Punch Settings / secret storage.

## Gemini / OpenRouter
- Gemini chat models fast first: gemini-4-hydrogen, gemini-3.8-flash, gemini-3.5-flash-lite, then neon/carbon. 404 means model not on that key, try next.
- Live voice models: gemini-4-live, gemini-3.8-live, gemini-3.1-flash-live-preview, older fallbacks after.
- OpenRouter: one key, many models, check model id exact, free models have low limits and privacy limits, never send private files to free endpoints.

## Free lookup
- DuckDuckGo instant answer: api.duckduckgo.com/?q=...&format=json&no_html=1. Wikipedia REST summary for topics. No key needed, 6s timeout, fail soft.
- Fresh facts (price, news, latest version) need live lookup, never guess from memory.

## GitHub
- Repo: github.com/JojoBlock/Punch. Releases hold Punch-Setup.exe + latest.yml + blockmap for auto-update.
- Push text files only via API tools; binaries and workflow files go through GitHub web upload.
- Version bump in package.json on every release, tag v<version>.

## Web safety
- Check the real domain before login/payment. Never enter card, bank, PAN, OTP for Aarif; he does payment steps himself.
- UPI first when paying. No payment to speed up reviews or jobs.
- Download only from official sites; SmartScreen warning is normal for new unsigned Punch builds: More info, Run anyway.
