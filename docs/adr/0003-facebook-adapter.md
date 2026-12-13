# ADR 0003 — Facebook source adapter (public caption, no login)

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Phase 5, first slice: import a recipe that lives in the caption of a **public** Facebook post / reel / video
- **Extends:** [ADR 0002](0002-url-import-pipeline.md) (URL import pipeline)

## Context

The requested use case: friends share recipes as Facebook posts and reels; the recipe text is in the
post caption. The owner may not always be logged in, and some posts may require login. The first
slice assumes **public** posts. Comments are a later slice. Deterministic extraction comes before AI.

Two things had to be established before writing code, because the brief forbids inventing platform
capabilities:

1. **Is a public caption reachable at all without authentication?** Verified by fetching real public
   reels through the project's own SSRF-guarded fetcher:
   - `facebook.com/reel/2235307077343513` → 200, ~0.9 MB, **full caption** available: a 1024-char copy
     in an embedded JSON `"text"` blob, plus the same text in `og:title` behind a
     `‏93K צפיות · ‏1.1K רגשות |` prefix.
   - `facebook.com/rubimichael2/videos/1219727379866492/` → 200, Hebrew caption, embedded JSON copy
     longer (1904 chars) than `og:title` (806).
   - `facebook.com/<page>/videos/<slug>/<id>/` → 200 with caption.
   - `og:description` is **truncated** (~200 chars) and is not a usable source on its own.
2. **What is not reachable?** Comments are absent from that HTML, and a non-public post returns a login
   shell instead of the caption. Per Meta's own
   [Page Feed reference](https://developers.facebook.com/docs/graph-api/reference/page/feed), reading a
   Page's posts needs `pages_read_engagement` + `pages_read_user_content` from someone who manages the
   Page (or the *Page Public Content Access* feature after app review), and video posts/Reels require
   being a Page admin.

## Decisions

### D1 — Public content only. No credential or session automation.

The owner proposed hard-coding Facebook credentials so the app could "log in as the user". **Not
implemented, deliberately:**

- It is **unnecessary** for the agreed scope: public captions are already readable (D-facts above).
- The project brief forbids it (§9: *"Do not build the core product around browser automation,
  session-cookie reuse, CAPTCHA bypass, or other access-control workarounds"*; §13.15 repeats it).
- It violates Meta's terms, risks the owner's **personal account** (checkpoints, 2FA, lockouts), and
  is the most brittle code in the system (breaks on markup changes *and* on every login challenge).

What happens instead when content is not public: the adapter reports `PARTIAL`, the job fails with the
stable code `CAPTION_UNAVAILABLE`, and the UI explains that the caption was not readable and offers
manual entry. A **paste-text channel** is the planned fallback (works for comments and private posts).
If a Page the owner administers is ever involved, the Graph API is the supported route — not scraping.

### D2 — Platform dispatch behind the existing `SourceContent` contract

`src/server/import/sources/types.ts` defines the brief's normalized shape (`accessStatus`, `text`,
`links`, `author`, `externalId`, `sourceType`). `pipeline.ts` dispatches on `isFacebookUrl(url)`:

```text
facebook.com -> facebook adapter -> caption parser -> NEEDS_REVIEW draft
anything else -> webpage adapter -> Schema.org JSON-LD -> NEEDS_REVIEW draft
```

Channels still only see `ImportJob` + drafts; no Facebook knowledge leaks into the domain or the UI
beyond status messages.

### D3 — Caption extraction ranks candidates instead of trusting one field

Facebook exposes the caption in several places with different fidelity, so the adapter collects
`og:title`, `og:description`, `description`, `twitter:description` and every embedded
`"text":"…"` blob, decodes each **individually** (decoding the whole document first can inject quotes
and break the surrounding JSON), strips the view/reaction prefix and a trailing ` | Author` credit, then
ranks: recipe-looking first, longest second. This matters in practice — a page can embed captions of
*related* posts too, and the truncated `og:description` would otherwise win by being simplest.

Author comes from the trailing credit, else from the account handle in the URL path, else `null`
(personal reels expose only a numeric owner id publicly).

### D4 — Deterministic caption parser, with honest fallbacks

`caption-parser.ts` follows Hebrew/English headings (`מצרכים` / `רכיבים` / `אופן הכנה` / `הוראות` /
`Ingredients:` / `Method:` / `Instructions:`), handles multiple sections per caption (a buns block and a
filling block become one flat recipe with section notes), `|`-separated captions, bullet markers,
numbered steps, and `Name: amount` lines. Ingredient amounts go through the same
`parseIngredientLine`/`parseQuantity` used by webpage imports, so `"3 וחצי"` stays verbatim next to
`3.5`, `"רבע כף"` becomes `רבע` + `כף`, `"כוס וחצי"` becomes `1.5` + `כוס`, and a unit without a count
(`"כף שמרים"`) stays unknown rather than becoming `1`.

Fallback ladder when structure is missing — never invent:

1. A link inside the caption is followed through the generic webpage extractor (`LINK_FROM_CAPTION`).
2. Otherwise the caption is kept **verbatim** in the draft's notes, with no ingredients/steps, and the
   job completes with `no_sections_detected` so the user can structure it.
3. No caption at all → `CAPTION_UNAVAILABLE` (blocked, no draft).

Known deliberate limit: free-form captions with no headings do not become structured recipes yet. That
is exactly the AI stage (Phase 3b), which will receive the caption evidence already stored on the job.

### D5 — Provenance on the source row, evidence on the job

`RecipeSource` records `platform = facebook.com`, `sourceType = VIDEO | POST` (from the URL shape),
`externalId` (reel/video/post id), `sourceAuthor`, and `accessStatus`. `ImportJob.extractionJson`
records the caption excerpt, candidate/section summaries, warnings, and the method
(`CAPTION`, `LINK_FROM_CAPTION`). Raw caption text is therefore inspectable even when the draft was
edited later, matching the brief's "store the raw extraction separately" rule.

## Consequences

- A public reel whose recipe is in the caption imports into a 15-ingredient, 2-method draft with
  section labels — verified against the owner's real URL, not a fixture.
- No credentials in config, no session handling, nothing to rotate, nothing that can lock the owner out.
- Facebook markup is not a contract: extraction is tested against captured HTML fixtures, and a redesign
  on their side degrades to `PARTIAL`/`CAPTION_UNAVAILABLE` rather than wrong data.
- Out of scope for now, explicitly: comments, private/friends-only posts, Graph API, video
  transcription (Phase 7), and any `robots.txt`/rate-limit policy beyond the pipeline's normal bounds
  (single-user, one page per request, honest user agent).

### D6 — Comment recipes: paste, not scrape (verified limitation)

A recipe frequently lives in a comment or a nested reply (usually the video author replying with the
ingredients), not in the caption. Before building anything, the public surfaces were tested against a
real reel:

| Surface | Result |
| --- | --- |
| `facebook.com/reel/<id>` HTML | no comment bodies; only `feedback.if_viewer_can_see_comments` (a permission node) |
| `mbasic.facebook.com/reel/<id>` | 302 → `login/?next=…` |
| `plugins/comments.php?href=…` | redirects to `plugins/feedback.php`, returns a JS shell (20 KB, no text) |
| `plugins/post.php?href=…` | JS shell, no text |

Comment bodies are therefore **not readable without an authorized API**, and per D1 this project does
not automate a logged-in session. What was built instead:

- **Paste-from-Facebook import** on `/import`: the user copies the author's comment (nested replies
  work identically — it is just text) and pastes it. The same deterministic caption parser runs, so
  `מצרכים` / `אופן הכנה` sections become ingredients and steps, and unparsable text is kept verbatim
  in the draft notes rather than guessed at.
- Provenance is honest: `RecipeSource.sourceType = COMMENT`, the post URL when supplied,
  `platform = facebook.com`, and `extractionJson.method = "PASTED_COMMENT"` with the text excerpt.
- **Real post author** is now captured from the page JSON (`"owner":{…,"name":"…"}`) — previously a
  reel's author was `null` because the URL carries no handle. This matters for the "same author as the
  video" rule.

If automatic comment reading is ever required, the supported route is the Graph API: a Page access
token from someone who manages the Page plus `pages_read_user_content` (per Meta's Page Feed docs),
and then a comment source that matches `comment.authorId` to the post `owner.id`. For a personal
profile's reel there is no API path at all, so paste remains the fallback either way.
