# AGENTS.md

Project rules for coding agents. They extend the global preferences.

Amigastos is a shared-expenses app for any occasion: trips, flatmates, dinners, gifts, couples. The plan lives in [docs/roadmap.md](docs/roadmap.md); the interface follows [DESIGN.md](DESIGN.md).

## Working

- `pnpm dev` runs the server and the web app with reload. `pnpm check` is the gate: format, lint, types, policies, tests and build. Run it before declaring work done.
- Commits are conventional (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`), sentence-case subjects, authored by the person directing the work, with no co-author trailers (commitlint rejects them). Name branches `<type>/<topic>`.
- Node and pnpm versions are pinned (`.node-version`, `package.json` engines) and dependencies are exact.

## Architecture

- `src/core/<context>/{domain,application,infrastructure}` plus a public `index.ts`. Domain imports only its own domain and `core/shared/domain`; application adds its own ports and `core/shared`; infrastructure may adapt other contexts only through their application services or public index.
- `src/platform` holds technical services (SQLite, logging) and depends only on itself and the shared kernel.
- `src/contracts` holds zod schemas and DTOs: only zod and other contracts. Every API procedure has an input schema and a DTO there.
- `src/server` assembles the core and the platform behind HTTP and serves the built web app. It never imports web code.
- `src/web` is the browser app. It imports only `contracts`, `locales` and itself.
- `src/locales` is pure data.
- The lint rule in `config/architecture.mjs` enforces all of this; `tests/policies/architecture.test.ts` pins its decisions.
- A context that must react to another is told through a callback the app wires when it assembles them (`onAccountDeleted` in `src/server/app.ts`), running inside the caller's unit of work. Never call another context's repository.

## Engineering practices

1. **Opaque identifiers and parsed values.** Services take branded types (`Opaque` in `src/core/shared/domain/opaque.ts`), never a bare `string` or number. A raw value becomes one only at a boundary, through the one checking constructor of its type (`toWeight`).
2. **Typed, exhaustive failures.** Expected failures are a per-operation union in a `Result`. Every `switch` over one ends in `assertNever`. The edge maps each kind to `{ code, params }`.
3. **Functional core, imperative shell.** Decisions are pure functions over plain facts. The shell loads facts, calls the core and carries out its plan.
4. **Deep modules.** A module hides real knowledge behind a small interface. Inline pass-throughs.
5. **Behavior lives with the concept.** Rules sit next to their type. Prefer types that make invalid states impossible over checks that reject them.
6. **High-signal tests.** Most tests hit the pure core with plain inputs. Use `test.each` for properties, a few real flows for the shell, and one test per failure kind at the edge.
7. **Private data out of logs.** Log lines are a dotted English event name plus plain fields (`src/platform/log.ts`). Never log payloads, rows or requests.
8. **Resilient remote calls.** Every call has a timeout. Retry only transient failures of safe operations. "Unavailable" is a typed failure.

## Rules

- Money is an integer count of minor units (`bigint`). Never use floating point for amounts. Division goes through `allocate` (`src/core/shared/domain/allocation.ts`), so shares always add up to the total.
- An expense paid in another currency keeps two facts: what was paid (`original`) and what it cost the group (`amount`). The rate is never stored and the cost is never worked out again on the server: the person wrote both down. Balances, shares and splits are always in the group's currency.
- The ways to divide an expense are one union (`Split` in `src/core/groups/domain/expense.ts`). A new way is a new case there, in the contract's `splitSchema` and in the stored `split_kind` check; a policy test keeps the three lists equal. A bill is divided in proportion to what each person had, in a unit where an equal part of any line is a whole number: never round a part before the final division.
- An expense that comes back is carried by the newest expense of its series (`repeats` on the expense, `src/core/groups/domain/repeat.ts`); there is no separate schedule to drift from the ledger. `GroupService.postDue` writes what is due and moves the repeat on in one transaction per group, so it is safe to call at any time and any number of times.
- What a group is for only decides which categories are offered (`occasionCategories`). Never make an expense's validity depend on the group's occasion.
- Every command that creates a record takes an `operationId`: a retry returns the first result instead of creating a second one. Changes and deletions are idempotent by nature (deleting what is gone succeeds).
- No human text in code. Interface text lives in `src/locales` (es-AR, en and pt-BR must match; a policy test fails otherwise). Errors carry dotted codes and params. Log and telemetry event names are dotted English.
- Schema changes are new steps in the migration list; a released step is never edited.
- A limit or a list both sides need (name lengths, the ways to split, the currencies, the occasions and their categories, the ways to come back) is written in the domain and in `src/contracts`, and a policy test in `tests/policies/single-source.test.ts` keeps the two equal. Never a third copy in the web app.
- The database refuses what the domain forbids where it can: a record names only members of its own group (composite foreign keys), amounts are positive, and the kinds of split are checked.
- Everything the web app keeps on the device goes through `src/web/lib/store.ts`, under a name that carries the account it belongs to, and is checked against its contract when read back: an older version of the app may have written it. Only additions (`expenses/add`, `payments/add`) wait without signal, in `src/web/lib/outbox.ts`; they are safe to send twice because of their `operationId`.
- Mail goes out through a courier the app wires into the context that needs it (`ResetCourier`), in the background: a mail that fails is logged without the address and never fails the request. A secret that travels by mail is stored only as its hash, works once, and sits after the `#` of its link.
- Passkeys live in the accounts context (`PasskeyService`); the checks of what a browser hands over are in `src/platform/passkeys/webauthn.ts`. A ceremony's challenge is kept by the server, works once and is used up before anything is checked. Adding a passkey asks for the password first; signing in with one answers the same refusal however it falls short; the holder must be verified by the device in both. Anything that takes over an account by mail removes its passkeys.
- A session is opened in one place (`createSessionOpener`), whichever way the account proved who it is. A new way to sign in uses it, and its procedures join `passwordProcedures` in the router so they are limited per client.
- Notices reach devices through the `notifications` context, in the background, after the thing they tell about is committed: telling never fails or delays the request, a replay of the same operation tells nobody twice, and whoever wrote the thing down is never told. The outcome is logged as counts, never who was told or what. A new thing worth telling is a new case of `GroupActivity` (`src/core/groups/domain/activity.ts`) with its audience decided there, and a text in every catalog under `push.`.
- The server posts only to the push services listed in `pushHosts` (`src/core/notifications/domain/subscription.ts`): an address a device hands in is checked there before it is stored, and redirects are never followed. A device is notified only while the session it subscribed under is live. Anything written in bulk from elsewhere (an import) passes `quiet` so it tells nobody.
- The answer to "mail me a reset link" is the same whether or not the address has an account. Keep it that way in anything that takes an address from someone not signed in.
- A change to a group is announced through `onGroupChanged`, which feeds the live stream. A new command that changes a group must go through the group service so it is announced.
- Function declarations, not arrow functions assigned to constants. JSDoc on every function.
- Styles are SCSS Modules read with bracket notation (`styles["class-name"]`), kebab-case classes, `@use` only, no `background` shorthand. Every literal comes from a token in `src/web/styles/tokens`; modules use `styles/_api.scss`. No inline styles.
- Controls are custom, not native-looking; icons, checks and carets are SVG, never text glyphs. Check every screen at 320, 390, 768, 1024 and 1440 px wide with no horizontal overflow.
