# Amigastos

Shared expenses for any occasion: trips, flatmates, dinners, gifts. Add what you paid, see who owes whom, settle up.

The plan is in [docs/roadmap.md](docs/roadmap.md).

## Develop

Needs the Node version in `.node-version` and the pnpm version in `package.json`.

```sh
pnpm install
pnpm dev      # web app on http://localhost:5173, server on http://localhost:3000
pnpm check    # format, lint, types, policies, tests and build
```

| Command              | What it does                                         |
| -------------------- | ---------------------------------------------------- |
| `pnpm dev`           | Server and web app with reload                       |
| `pnpm build`         | Web app into `out/web`, server into `out/server`     |
| `pnpm start`         | Run the built server, which also serves the web app  |
| `pnpm check`         | The gate: everything below, then the build           |
| `pnpm format`        | Format with Prettier                                 |
| `pnpm lint`          | oxlint for code, stylelint for styles                |
| `pnpm typecheck`     | TypeScript, server and web                           |
| `pnpm test`          | Unit tests                                           |
| `pnpm test:policies` | Repository policies: architecture, language catalogs |
| `pnpm icons`         | Draw the app's icons again from the design tokens    |

## Settings

Environment variables, all optional (see `.env.example`):

| Variable                | Default                                       | Meaning                                                             |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| `PORT`                  | `3000`                                        | Port the server listens on                                          |
| `AMIGASTOS_DATABASE`    | `data/amigastos.sqlite`                       | SQLite file                                                         |
| `AMIGASTOS_WEB_DIR`     | `out/web`                                     | Folder with the built web app                                       |
| `AMIGASTOS_ORIGINS`     | `http://localhost:5173,http://localhost:3000` | Pages allowed to call the API, comma-separated                      |
| `AMIGASTOS_TRUST_PROXY` | `false`                                       | Whether a proxy in front sends each client's address in `X-Real-IP` |
| `AMIGASTOS_MAIL_URL`    |                                               | Mail server for reset links: `smtps://user:password@host:465`       |
| `AMIGASTOS_MAIL_FROM`   |                                               | Address reset links are sent from; goes with `AMIGASTOS_MAIL_URL`   |

Without the two mail settings the app works, but nobody can reset a forgotten password. Any provider that takes SMTP over TLS
on port 465 works, so changing provider is changing one variable.

Passkeys need no setting either. They are made for the host of the first address in `AMIGASTOS_ORIGINS` and answer only
on the pages listed there, so moving the app to another host leaves every passkey behind: people sign in with their
password and add them again.

Notifications need no setting: the server makes its own key pair on first start and keeps it in the database. To notify a
device it calls that device's browser push service (Google, Mozilla, Apple or Microsoft) over HTTPS, so the server needs to
reach them. What it sends is encrypted for the device; the push service in between cannot read it.

## Layout

```
src/core        domain, by bounded context; shared kernel in core/shared
src/platform    technical services: SQLite, logging, mail, web push, passkey checks
src/contracts   zod schemas and DTOs shared by server and web
src/server      HTTP server: the API and the built web app
src/web         React web app; src/web/worker is the service worker that keeps it for offline use
src/locales     interface text: es-AR, en, pt-BR
config          lint and architecture policy
tests/policies  checks on the repository itself
```

## Deploy

`compose.yaml` runs the app in Docker with the SQLite file in a volume. `scripts/backup.sh` takes an encrypted snapshot of the database.

```sh
docker compose up -d --build --wait
```
