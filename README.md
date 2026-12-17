# Splitter

Group trip money app: log shared expenses, see who owes whom, settle up with the fewest transfers, and get a wrap-up when the trip ends. Mobile first, with a full sidebar layout on desktop. Light, dark and system themes. English and Spanish. Installable PWA.

## Stack

- **Next.js 16** (App Router, server actions, Turbopack) + **React 19**
- **SQLite** via **Drizzle ORM** + **libSQL** — a local file, also in production
- **SCSS modules** with design tokens (`styles/`)
- **TypeScript 7**, **Vitest**, **ESLint 10**

## Getting started

```bash
pnpm install
cp .env.example .env.local   # optional: defaults to a local file
pnpm db:seed                 # optional: two demo trips
pnpm dev
```

Migrations run automatically on server start (`instrumentation.ts`). The local database lives in `.data/` (git-ignored).

## Scripts

| Script             | What it does                                                         |
| ------------------ | -------------------------------------------------------------------- |
| `pnpm dev`         | Dev server                                                           |
| `pnpm build`       | Production build                                                     |
| `pnpm start`       | Serve the production build (service worker registers only here)      |
| `pnpm lint`        | ESLint                                                               |
| `pnpm typecheck`   | `tsc --noEmit`                                                       |
| `pnpm test`        | Domain unit + property tests (money parsing, splits, debt minimizer) |
| `pnpm db:generate` | Generate a migration from `lib/db/schema.ts`                         |
| `pnpm db:migrate`  | Apply migrations                                                     |
| `pnpm db:seed`     | Insert demo trips                                                    |
| `pnpm db:studio`   | Drizzle Studio                                                       |
| `pnpm icons`       | Regenerate app/PWA icons                                             |

## Configuration

| Variable              | Default                         | Notes                                    |
| --------------------- | ------------------------------- | ---------------------------------------- |
| `DATABASE_URL`        | `file:.data/expense-splitter.db` | `libsql://…` for Turso                   |
| `DATABASE_AUTH_TOKEN` | —                               | Required for remote libSQL/Turso         |

Serverless hosts (e.g. Vercel) have no persistent disk: point `DATABASE_URL` at Turso there. Vercel production refuses to start without it; previews without it use a throwaway `/tmp` database.

## Deploy

Production runs on the shared server described in `sideworks-server`: this repository is cloned to `/opt/amigastos`, `compose.yaml` builds the image (`Dockerfile`, Node 26) and keeps the SQLite file in the `data` volume. The app joins the external `edge` network as `amigastos-web`, and the shared Caddy serves it at `amigastos.sideworks.site`. Port `127.0.0.1:3500` answers on the server itself.

```bash
cd /opt/amigastos && git pull && docker compose up -d --build --wait
```

`scripts/backup.sh` takes the nightly encrypted copy (run by the server's `amigastos-backup` job): an online snapshot (`scripts/snapshot.mjs`), encrypted with `age` to `backups/recipient.txt`, 30 days kept.

## Architecture

```
app/                 routes (server components) + route handlers
components/          ui primitives, shell, trip widgets, forms, PWA
lib/domain/          pure logic: money (integer minor units), ledger, summary
lib/db/              Drizzle schema, client, migrations
lib/data/            cached read queries
lib/actions/         server actions (validated, atomic batches)
lib/i18n/            typed dictionaries (en, es) + Intl formatting
drizzle/             SQL migrations
```

- Money is stored as integers in the currency's minor unit; even splits distribute the remainder deterministically, so shares always sum to the total.
- Balances are derived, never stored: `paid − owed + sent − received`.
- "Settle up" uses a greedy minimizer: at most `n − 1` transfers.
- The current person ("you") is remembered per trip in a cookie; there are no accounts.

## Tooling note

`typescript-eslint` does not support the TypeScript 7 API yet. `.pnpmfile.cjs` points its `typescript` import at the official TS 6 side-by-side package (`@typescript/typescript6`), while the project itself type-checks with TS 7. Remove the hook once typescript-eslint supports TS 7.
