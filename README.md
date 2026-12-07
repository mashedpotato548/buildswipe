# BuildSwipe

A web app where a non-technical colleague describes a feature, an AI coding
agent builds it in the company's GitHub repository, a QA agent films each
acceptance test, and the CTO merges or rejects with a swipe.

- Brief: [`docs/PROMPT_MVP.md`](docs/PROMPT_MVP.md)
- Decisions and verified facts: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Progress journal: [`docs/JOURNAL.md`](docs/JOURNAL.md)
- Accounts to create: [`docs/COMPTES.md`](docs/COMPTES.md)

```bash
npm install
npm run dev        # http://localhost:3000 — /sample needs no account or key
npm run check      # types, lint, unit tests, end-to-end tests
```

Without any environment variable the app shows the sample deck (`/sample`) and
a setup checklist (`/setup`). Sign-in, the database and push notifications
each switch on when their variables are present; see `.env.example`.
