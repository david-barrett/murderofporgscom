# Murder of Porgs

The site for a Star Wars: Unlimited (SWU) team, at murderofporgs.com: a blog plus deck tools. React 19, Vite and Tailwind 4 on the client, and a Hono Worker on Cloudflare with D1.

@AGENTS.md

AGENTS.md covers looking up Cloudflare docs. README.md starts with template text, but its SEO, metrics and D1 sections are about this site.

## Deploying

**Pushing to `main` deploys to production.** Don't push to `main`, run `npm run deploy`, or use any `--remote` D1 command unless asked.

Before a push, check `git status` for untracked files that the code imports. They work locally but break the Cloudflare build.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Client and Worker at http://localhost:5173, with local D1 |
| `npm run test:run` | All tests, once (`npm test` watches) |
| `npx vitest run src/lib/decks.test.ts` | One test file |
| `npx tsc -b` | Type check |
| `npm run lint` | ESLint. It already reports errors, so check that you add none |
| `npm run qbuild` | Build from the cached card data |
| `npm run build` | Build after downloading fresh data, which rewrites files in `src/data`. If the card download fails, it uses the committed cache |
| `npm run db:migrate:local` | Apply D1 migrations locally |

Run the tests and the type check before committing. `.github/workflows/check.yml` runs the tests and `qbuild` on pushes to `main` and on pull requests. It doesn't stop the Cloudflare deploy.

Feature ideas are logged in `FEATURE_IDEAS.md`.

## Layout

- `src/lib`: shared logic with no React, and its tests (`*.test.ts`)
  - `decks.ts`: card and deck types, parsing, card IDs and image URLs
  - `deckProto.ts`: share link encoding
  - `deckImage.ts`: draws the deck image on a canvas (browser only)
  - `deckGrader.ts`, `synergyFinder.ts`, `wrapped.ts`: logic for the tool pages
  - `metaStats.ts`: what recent top 8 decks play. `legality.ts`: reprints and Premier sets
  - `aiPrompts.ts`: the coach and synergy prompts, with their reply schemas
  - `aiResponses.ts`: checks Gemini's JSON replies. It drops unknown fields, so a new field in a prompt or schema needs adding here too
- `src/react-app`: pages, components and layout. Routes are in `App.tsx`, and every page except home and not-found loads on demand
  - `lib/consts.ts`: set colours, ban lists and special card rules. Rotation dates are worked out from `sets-cache.json`
- `src/worker/index.ts`: all `/api` routes
- `src/gemini.ts`: Gemini calls with Langfuse tracing. The AI routes return a `traceId`, and `/api/feedback` saves a user's rating to that trace as a `user-feedback` score
- `src/data`: generated card, set and meta deck caches. Change the scripts, not the JSON
- `content`: blog posts, tags and authors. Velite compiles them to `.velite`, imported as `#velite`

The "builder" is the Leader Synergy page (`/synergy`), after "Build 50-Card Deck" is pressed.

## Deck grades

Gemini decides the grade, not fixed rules. Code only checks that the deck has enough cards, and gives Gemini facts to judge from. There is no grade without Gemini.

- `/api/coach` returns the grade and the advice together. The browser only sends card IDs and counts, and the Worker looks up the rest.
- Each grade is saved in the D1 table `deck_grades` and reused while the deck is unchanged. Raise `COACH_PROMPT_VERSION` after changing the coach prompt, or when a new set should bring new grades.
- `npm run regen-meta-v2` downloads the latest 100 top 8 decks, which the grader and builder both use. Run it after `npm run regen-cards`.

## Card IDs

- IDs look like `SOR_059`: set code, underscore, number padded to three digits.
- The card cache doesn't pad IBH and TS26 numbers (`IBH_11`). Don't index the cache directly with a padded ID: use `parseSWUDBDeck` or `findCardData`, which handle both.
- The card image API needs the number exactly as the cache has it. `ibh/11` works and `ibh/011` is a 404.
- A card can be printed in several sets, so its name doesn't identify one ID.
- IDs like `ASH_T02` are tokens. They don't go in decks.

## Share links

`/deck?d=<token>` holds the whole deck, with nothing stored on the server. The token is a base64url protobuf, and the schema is in a comment in `deckProto.ts`.

The grader takes the same token: `/deckgrader?d=<token>&tab=<tab>`. It rewrites the address when the deck or tab changes.

Links already shared must keep working:

- Only append to `ProtoSetId`. Never renumber or reuse a value.
- To change the format, raise `DECK_PROTO_VERSION` and keep decoding the older versions.
- If the "wire format stable" test fails, fix the code, not the expected token.

The deck name is left out on purpose, to keep links short.

Chat apps read only the HTML, so the Worker adds link preview tags to `/deck` (`src/worker/deckPage.ts`). `run_worker_first` in `wrangler.json` lists the only paths that reach the Worker, so a new Worker route outside `/api` must be added there.

## Adding a set

1. Append its code to `ProtoSetId` in `src/lib/deckProto.ts`. Until then, decks with its cards can't be shared.
2. Add its number to `SET_NUMBER_MAP` in `src/lib/decks.ts`, used to read IDs from official card image URLs.
3. Optionally give it badge colours in `SET_OVERRIDES` in `src/react-app/lib/consts.ts`. Its name and dates come from `sets-cache.json`.
4. If it's only in preview, add it to `PREVIEW_SETS` in `scripts/build-card-cache.cjs`.
5. Run `npm run regen-cards`, then the tests. One test checks that every cached card can be shared.

## Gotchas

- `vitest.config.ts` leaves out the Cloudflare plugin on purpose, because Vitest won't start with it. Aliases in `vite.config.ts` need repeating there.
- The site header has `z-index: 100`, so full-screen popups need a higher one.
- Secrets go in `.dev.vars`, which is ignored by git. `.dev.vars.example` lists the keys. Without `GEMINI_API_KEY`, Leader Synergy uses its built-in scoring.
