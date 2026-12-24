# UI automation

End-to-end browser tests for the Savora website. They run against a **disposable** SQLite
database in the git-ignored `.automation/` directory and an isolated `next dev` build cache, so
they never touch `prisma/dev.db` or the Docker `savora-data` volume. Nothing under `tests/` is
included in the self-contained `deploy/` folder built by `npm run deploy:prepare`, and
`.dockerignore` keeps tests out of the Docker build context.

```bash
npm run test:automation          # headless
npm run test:automation:headed   # watch the browser
```

Requirements:

- Google Chrome installed locally (the default Playwright channel). To use another browser,
  install it and set `AUTOMATION_BROWSER_CHANNEL` (for example
  `npx playwright install chromium` + `AUTOMATION_BROWSER_CHANNEL=chromium`).
- `@playwright/test` is a dev dependency; no browser download is needed for the default Chrome
  channel.

The runner starts its own server (`start-test-server.ts`):

1. resets `.automation/` with a fresh DB and runs `prisma migrate deploy`,
2. seeds the automation account (`AUTOMATION_USERNAME` / `AUTOMATION_EMAIL` /
   `AUTOMATION_PASSWORD`, default `automation` / `automation@example.com` /
   `automation-password-123`),
3. starts Next on `AUTOMATION_PORT` (default `3210`) with `NEXT_DIST_DIR=.next-automation`.

Set `AUTOMATION_BASE_URL` to skip the managed server and point the tests at an already-running
instance instead (that instance must have the same seeded credentials). In that mode the tests
still create recipes in that instance's database, so prefer the managed server.

## Saved ChatGPT sample

`fixtures/chatgpt-share-0f1e2d3c-4b5a-4968-8776-655443322110.json` is the real public share
payload saved from:

<https://chatgpt.com/share/0f1e2d3c-4b5a-4968-8776-655443322110?ogimg=plain>

It was fetched from the public endpoint the share page itself uses:

```bash
curl -sL -A "SavoraBot/0.1 (personal recipe archive; single user, one page per request)" \
  "https://chatgpt.com/backend-api/share/0f1e2d3c-4b5a-4968-8776-655443322110" \
  -o tests/automation/fixtures/chatgpt-share-0f1e2d3c-4b5a-4968-8776-655443322110.json
```

The share HTML page is only an app shell; the JSON is the conversation content.

`specs/conversation-import.spec.ts` derives a `User:` / `ChatGPT:` pasted transcript from that
JSON at test time (filtering hidden/system turns and non-text parts, like the share adapter) and
drives the real UI:

- login with the seeded automation account,
- New Recipe → **שיחה** → paste the saved conversation, AI unchecked,
- review page shows **two** recipe candidates in order,
- trailing follow-up questions are change proposals on the first recipe, not extra recipes,
- the sauce candidate shows two versions (base + variant) with the latest preselected,
- preview renders ingredients and steps,
- saving both candidates produces **two** recipes in the library,
- the browser reports no console errors or uncaught page errors.

Because the test imports the paste text instead of calling chatgpt.com, it stays green offline;
the live share endpoint is covered separately by the injected-fetch unit tests in
`src/server/import/conversation/share-link.test.ts`.
