# Atlas Trading back office

A small order-tracking back office for Atlas Trading, a fictional wholesaler:
the list of orders with a status filter and a search, the detail of an order
with its line items, and the list of customers. Sign-in is a demo: any e-mail
address works, there is no password and no e-mail is sent.

Next.js (App Router) and TypeScript, PostgreSQL through the `pg` driver with
plain SQL migrations, plain CSS, Vitest.

## Run it locally

You need Node.js 22.9 or later and a PostgreSQL database (16 is used in CI).

```bash
npm ci
cp .env.example .env    # then set DATABASE_URL and SESSION_SECRET in .env
npm run db:migrate
npm run db:seed
npm run build
npm start               # http://localhost:3000 (or `npm run dev` while developing)
```

`GET /api/health` answers `200 {"ok":true}` when the application can reach the
database, `503` otherwise. It needs no sign-in.

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string, for the app and the `db:*` scripts |
| `SESSION_SECRET` | yes | Key that signs the session cookie, at least 16 characters (`openssl rand -hex 32`) |
| `PORT` | no | Port of `npm run dev` and `npm start`, 3000 by default |
| `TEST_DATABASE_URL` | no | Throwaway database for the integration tests |

The app and the `db:*` scripts read `.env` when it exists; variables already
set in the environment win. The session cookie is marked `Secure` in
production (`npm start`): use HTTPS, or `localhost`, to sign in.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with reloading |
| `npm run build` | Production build (needs no database) |
| `npm start` | Serves the production build on `0.0.0.0:$PORT` |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generates the route types, then TypeScript in strict mode |
| `npm test` | Unit tests; with `TEST_DATABASE_URL` set, the integration tests too |
| `npm run db:migrate` | Applies the new SQL files of `db/migrations/`, in order |
| `npm run db:seed` | Loads the sample data (13 customers, 40 orders); safe to run again |

## Where things live

```
db/migrations/     SQL migrations, applied in file-name order
db/seed-data.mjs   the sample data
scripts/           db:migrate and db:seed
src/app/           pages and routes (Next.js App Router)
src/components/    shared interface components
src/db/            data access: every SQL query of the application
src/lib/           pure logic (money, dates, filters, session) with its unit tests
src/proxy.ts       requires a session on everything except /login and /api/health
tests/             seed-data test and integration tests
```

Conventions for contributors, human or AI, are in [CLAUDE.md](CLAUDE.md).
