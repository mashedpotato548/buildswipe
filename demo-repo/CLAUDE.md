# Atlas Trading back office — conventions

@AGENTS.md

A small order-tracking application: Next.js App Router, TypeScript strict,
PostgreSQL through `pg` with plain SQL (no ORM), plain CSS, Vitest. See
`README.md` for how to run it.

## Before you finish

Run these three and fix what they report. A change is not done until all are green.

```bash
npm run lint
npm run typecheck
npm test
```

`npm test` needs no database. The integration tests in `tests/integration/`
run only when `TEST_DATABASE_URL` points at a PostgreSQL database
(`TEST_DATABASE_URL=postgres://... npm test`); they migrate and seed it
themselves. CI runs everything, plus `npm run build`.

## Where things live

| Path | What belongs there |
|---|---|
| `src/lib/` | Pure logic in plain `.ts` files: no database, no cookies, no React. Each file has its `*.test.ts` next to it. |
| `src/db/` | Data access. Every SQL query of the application lives here, as a function returning typed objects. |
| `src/app/` | Pages and Route Handlers. Keep them thin: parse the input with `src/lib`, call `src/db`, render. |
| `src/app/(app)/` | The signed-in pages; they share the header from `layout.tsx`. `(app)` is not part of the URL. |
| `src/components/` | Small shared components. |
| `src/app/globals.css` | The only stylesheet. Plain CSS, colours as custom properties at the top. |
| `src/proxy.ts` | Session check in front of every page and route (this Next.js version calls middleware "proxy"). |
| `db/migrations/` | SQL migrations, applied in file-name order by `npm run db:migrate`. |
| `db/seed-data.mjs` | The sample data loaded by `npm run db:seed`. |
| `tests/integration/` | Tests of `src/db` against a real database. |

## Rules

- **Every user-facing behaviour gets a test.** Logic goes in `src/lib` with a
  unit test; a new query in `src/db` gets an integration test.
- **No new dependency without a reason.** The runtime dependencies are `next`,
  `react`, `react-dom` and `pg`. Prefer the platform and the standard library;
  if a package is truly needed, say why in the pull request.
- **Money is stored as integer centimes** (1 MAD = 100 centimes), in columns
  and variables named `...Centimes` / `..._centimes`. Never use floating-point
  dirhams. Format only for display, with `formatMad` from `src/lib/money.ts`.
- **Dates are stored and shown in UTC** (`timestamptz` columns, `formatDate`
  and `formatDateTime` from `src/lib/dates.ts`). Do not format with the
  server's or the browser's local time zone.
- **SQL**: always pass values as parameters (`$1`, `$2`), never build them into
  the query text. Never edit a migration that has been applied; add a new
  numbered file (`004_...sql`). If the sample data must change, update
  `db/seed-data.mjs` and keep it fixed: no randomness, no "now".
- **Access**: everything requires a session unless its path is listed in
  `src/lib/access.ts`. Pages that read data also start with
  `await requireSession()`.
- **Forms** post to Route Handlers (`src/app/auth/...`) or use `method="get"`
  with the state in the URL, as the order filters do. They work without
  JavaScript and behind any reverse proxy.
- **Interface**: English only. Server Components by default; add
  `"use client"` only when the browser is needed. Give controls a visible
  label and tables a caption, so that people and tests can find them by name.
  Pages must stay usable at 360 px wide: wide tables scroll inside
  `.table-scroll`, the page itself never scrolls sideways.
- Comments explain why, not what.
