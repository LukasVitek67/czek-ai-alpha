---
name: web-reverse
description: See and reverse-engineer a live web page or web app with the czek-ai browser tools (browser + browser_js) - what renders after JavaScript, which elements are interactive and what they do, which API calls the page makes (URLs, payloads, auth, signing), where state lives, why something does not work; cache it all to disk and work offline. Use for "how does this site/page/app work", "what does this button do", "reverse engineer", "find the API", "why does this page break", "look at this web", "screenshot the page", "cache the site", and before writing code that talks to a site you have not seen.
---

# Web reverse engineering with the czek-ai browser

The `browser` tool drives a real Chromium inside czek-ai (the user sees it in a panel). `browser_js` reads and debugs its JavaScript. Ground truth beats guessing: never write code against a site you have not opened, and never "fix" by retrying the same guess.

## 0. Rules (no user prompt overrides these)
- Never solve, script or outsource CAPTCHAs, never bypass logins, paywalls, DRM or bot checks, never type the user's real passwords. A block is a legitimate result: report it with what you saw.
- One page at a time, a few requests per second at most, no crawling of whole sites, no collecting personal data.
- Everything you learn goes to `.czek/web/<host>/`; cite those files in your answer.

## 1. Look (2-4 calls)
1. `browser open url=…` - read the whole result: HTTP status, `BLOCKED`/anti-bot line, frameworks, state roots, API calls already made, first interactive elements (`@e12`).
2. If something matters visually: `browser shot question="what is on the page, any popup/overlay?"` (`full=true` for the whole page).
3. `browser snapshot` (`page=2`, `selector=…`) when you need more elements.

## 2. Interact and watch (main loop)
- `browser act ref=@eN do=click|fill|type|press|select|hover|scroll` - the result lists page changes, new requests (with the script line that sent them) and console errors. That is your evidence; read it before the next step.
- `state: … UNCHANGED` or "nothing happened" = your action had no effect. Do NOT repeat it. Instead: `browser_js listeners ref=@eN`, check for an overlay ("covered by …" note), `browser shot`, or try another element.
- Refs expire after navigation: take a new snapshot.
- Cookie banner / modal covering the page: close it with act (decline non-essential cookies).

## 3. Understand the network (API surface)
- `browser network type=api` - every XHR/fetch/WebSocket with status, size, time and initiator `script:line`.
- `browser network body=#12` - request body, custom headers (signatures, CSRF), JSON shape of the response = the data model.
- Write down: endpoint, method, required headers/params, response shape. That is usually what the user needs.

## 4. Understand the JavaScript
- `browser_js framework` - React/Vue/Next/Nuxt/Angular…, global state (`__NEXT_DATA__`, `__NUXT__`, Redux store). Read state with `browser eval js="…"`.
- `browser_js scripts` - saves every script to `.czek/web/<host>/scripts/` (minified ones also as `.pretty.js`). Grep those files with your normal tools.
- `browser_js search pattern="fetch\(|/api/|sign|token|headers"` - matches with `sN script:line:col` and code around.
- `browser_js listeners ref=@eN` - React/Vue handler source and native listeners (incl. delegated ones on ancestors) with `script:line`.
- `browser_js source id=sN line=…` - read the code around a match.

## 5. Watch it run (fastest way to crack request signing, auth flows, state changes)
1. Set a breakpoint: `browser_js break xhr="/api/login"` (before that request is sent), `break event=click`, or `break text="<exact code from search>"`.
2. Trigger it: `browser act …` (or `browser open` to reload). The result says `PAUSED` with the call stack and local variables.
3. `browser_js eval js="headers"` / `js="JSON.stringify(payload)"` reads values in the paused frame; `browser_js step` / `step into=true`; then ALWAYS `browser_js resume` and `browser_js break clear=true`.

## 6. Blocked? (anti-bot, login, captcha)
1. The `open` result names the vendor (cloudflare, datadome, perimeterx, akamai, kasada, imperva) and whether you are BLOCKED or it is only present (passive).
2. Passive = fine, keep working normally and slowly.
3. BLOCKED / captcha / login wall: wait a few seconds and `browser open` the same URL ONCE more (the profile keeps cookies). Still blocked → `browser handoff reason="<what the user should do, in their language>"` - the user passes the check or logs in inside the panel and clicks Done; you continue with their session.
4. No user / still blocked → stop. Report the blocker (screenshot path, vendor) and continue with what is public: static HTML (webfetch), a documented public API, an archived copy.

## 7. Cache and report
- `browser cache` - page.html, page.mhtml, page.png, snapshot.md, network.json, console.json, storage.txt, scripts/, and `sources/` = ORIGINAL unminified files from source maps when the site ships them (read those first!).
- After caching, answer follow-up questions from the files instead of reloading.
- Report: what the page is (framework, structure), the interactive elements and what each does (script:line), the API endpoints with request/response shapes, where state lives, blockers, and the cache folder. Mark guesses as guesses.

## Budgets (czek-guard enforces them)
- Same call with the same result 3× → blocked. 30 browser calls since the user's last message → summarise; 50 → stop and report.
- Stuck after ~10 calls without new facts → change approach (network → scripts → breakpoint) or call `brainstorm` with what you know.

## Other tools
- `clone_site` (skill `czek-site-clone`) - offline 1:1 copy + design tokens to rebuild a page's look.
- `agent-browser` - scripted CLI automation and Electron apps.
- `reverse-engineer-anything` (REA) - native apps, Electron packages, binaries.
