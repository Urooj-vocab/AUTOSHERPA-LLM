# Whatsapp Guided Flow — Paraphrase + Rule Engine Integration

Repository snapshot: includes a rule-engine wrapper, slot store, slot requirements, new flows (BrowseCars, Valuation, TestDrive), a safe LLM paraphraser (Gemini) fallback, and selective paraphrasing wiring.

This documentation explains the code changes, how to integrate, and how to test locally and in CI.

---

## Summary of changes

- Added LLM paraphraser with guardrails
  - `utils/llmHandler.js` — `paraphraseResponse` / `paraphraseText` exposed. REST-first with SDK-preferring logic. System prompt forces: "Do NOT add new information".
- Selective paraphrasing API
  - `utils/responseGenerator.js` — `generateResponse(payload, options)` that applies paraphrasing only for `type: 'text'` when `options.paraphrase=true` and `LLM_ENABLED=true`.
- Flows updated to use selective paraphrasing
  - `flows/browseCars.js` — paraphrase: true for user-friendly browse responses and lists.
  - `flows/testDrive.js` — paraphrase: false for transactional booking confirmations.
  - `flows/valuation.js` — paraphrase: false for valuation confirmations.
- Smoke/test scripts
  - `scripts/test_paraphrase.js` — verifies paraphraseResponse locally.
  - `scripts/test_generate_response.js` — verifies `generateResponse` behavior.
  - `scripts/test_flows_local.js` — local flow calls (note: uses DB if available).

---

## Files touched (high level)

- utils/llmHandler.js — LLM fallback and paraphraser
- utils/responseGenerator.js — selective paraphrase wrapper (generateResponse)
- flows/browseCars.js — wired to generateResponse(..., { paraphrase: true })
- flows/testDrive.js — wired to generateResponse(..., { paraphrase: false })
- flows/valuation.js — wired to generateResponse(..., { paraphrase: false })
- scripts/* — smoke test scripts

---

## Environment variables

Create a `.env` file in the project root with the following keys (examples):

GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=models/gemini-2.5-flash   # optional
LLM_ENABLED=true                        # turn paraphraser on/off
DATABASE_URL=postgres://user:pass@host:5432/dbname

Notes:
- If `GEMINI_API_KEY` is missing, paraphraser gracefully falls back to returning original text.
- Keep `.env` out of git (this repo includes `.gitignore` to that effect).

---

## How to run locally (dev)

Install dependencies:

```powershell
npm install
```

Run the paraphrase smoke test (requires GEMINI_API_KEY & LLM_ENABLED=true):

```powershell
node -r dotenv/config scripts/test_paraphrase.js
```

Test `generateResponse` behavior (selective paraphrasing):

```powershell
node -r dotenv/config scripts/test_generate_response.js
```

Run flow smoke tests (these attempt DB connections, so set `DATABASE_URL` or expect DB error fallback):

```powershell
node -r dotenv/config scripts/test_flows_local.js
```

---

## How to integrate into main app (for other developers)

1. Pull branch / clone this repo.
2. Ensure your environment contains the keys above.
3. In your routing code / webhook, call your rule engine and flow handlers as before. Flow handlers now return payload objects via `generateResponse(...)` that are ready to POST to the WhatsApp API.
   - Example integration snippet (pseudo):

```js
const { handleBrowseCars } = require('./flows/browseCars');
const { sendResponse } = require('./utils/sender'); // your HTTP sender

const intentResult = await handleBrowseCars(slots);
// intentResult is already a WhatsApp-ready payload from generateResponse
await sendResponse(intentResult); // implement or reuse existing send logic
```

4. Decide which messages should be paraphrased. By default: browse/listing messages = paraphrase:true; booking/IDs = paraphrase:false.

Notes for integrators:
- Only call paraphrase on deterministic system-generated strings (not on arbitrary user input).
- Keep paraphrase disabled for IDs, OTPs, money amounts requiring exactness.

---

## Testing matrix (recommended)

1. Unit tests
   - Add a Jest test for `paraphraseResponse` that stubs the HTTP/SDK call and verifies the paraphraser returns the cleaned text and does not add new entities.
2. Integration tests
   - Mock `pool.query` to test flows: browseCars success path returns list payload with paraphrase:true; testDrive returns transactional text unchanged.
3. Manual smoke tests
   - Use `scripts/test_generate_response.js` and `scripts/test_paraphrase.js`.

---

## Commit & Push

This workspace includes the code changes. To push to GitHub (you will need push access / PAT configured), run:

```powershell
git init
git add .
git commit -m "Add LLM paraphraser, selective paraphrasing, wire into flows and tests"
git branch -M main
git remote add origin https://github.com/Sneha-vocab/Whatsapp_guided_flow
git push -u origin main
```

If push fails due to authentication, generate a personal access token (PAT) and use HTTPS remote with token or add an SSH remote.

---

## Developer notes / checklist

- Paraphraser guardrails: the system prompt disallows inventing facts. Keep paraphrasing limited to deterministic outputs.
- Consider adding metrics/logging to track paraphrase usage and failures.
- For production, rate-limit LLM calls and cache paraphrased outputs for repeated messages.

---

If you want, I can also create unit tests and open a PR to the given GitHub repo, or attempt to push these changes now (I can run git commands; you will need appropriate credentials on this machine). Tell me which you'd prefer.
