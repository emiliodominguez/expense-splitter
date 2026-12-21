# Roadmap

Amigastos is built in phases. Each phase ends deployed and usable.

## Phase 0: Foundation (done)

Tooling and the `pnpm check` gate, the architecture lint, the three language catalogs, the design tokens, the server skeleton on SQLite with migrations, exact money division, and the Docker deployment.

## Phase 1: Accounts and the core ledger (done)

- **Accounts:** sign up, sign in, sign out, sessions, profile (name, language), change password, delete account.
- **Groups** for any occasion, in one of sixteen currencies, with up to 100 members. Invite by link; an invited person joins with their account, or is added by name and claims their place later.
- **Expenses** split equally, by exact amounts, by percentages or by parts, with payer and date.
- **Balances** per person, and settle-up with the fewest payments (exact up to 16 open balances).
- **Payments** recorded between members, in one press from a suggested transfer.
- The visual identity, recorded in `DESIGN.md`.

Left for later phases: password reset (it needs a mail provider), avatars, a default currency per account, categories and notes on expenses, and paging through long histories.

## Phase 2: Offline and live (done)

- **Live.** Everyone looking at a group sees a change as it happens: the server tells each open group over a stream (`/api/live/groups/<id>`) and the app loads it again.
- **Installable.** A manifest, icons drawn by `pnpm icons`, and a worker that keeps the app's own files, so it opens from a phone's home screen with no signal.
- **Offline reading.** The device keeps the last answer for the list of groups and for each group opened. Without signal the app opens signed in on that copy, and says it is a saved copy.
- **Offline writing.** An expense or a payment added without signal waits on the device, is shown as waiting in its group, and is sent in order when signal is back. Sending twice adds once. What the server refuses stays visible with the reason until the person discards it.

Left for later: editing and deleting without signal, and creating groups or adding people without signal.

## Phase 3: Real money (done)

- **Any currency in any group.** An expense can be paid in a currency other than the group's. The person types what was paid and the rate of the day (the group's last rate for that currency is offered), and the expense keeps both what was paid and what it cost the group. Balances and the split stay in the group's currency.
- **Where to pay.** A profile holds where the person wants to be paid (an alias, a CVU, a key). It is sent only to whoever is suggested to pay them, with a button to copy it.
- **Asking for it.** Whoever is owed sends a message from the settle-up list through the phone's own sharing (or copies it): who owes what, for which group, where to pay, and the link back.

Left for later: looking rates up automatically, and a public page for a request that opens without an account.

## Phase 4: Bills (done, except reading a photo)

- **A bill, line by line.** An expense can be divided as a bill: each line is what it was, what it cost and who had it; a line several people had is shared equally among them.
- **Tip and tax spread fairly.** Whatever the expense cost beyond its lines falls on each person in proportion to what they had. Nothing is rounded along the way, so two people who had the same owe the same, and the shares always add up to the total.

Left for later: reading the lines from a photograph of the bill. It needs a service outside the app to read the picture, which is a choice still to be made (which one, what it costs, and that receipts would leave the server).

## Phase 5: Occasions (done)

- **What the group is for.** A group says what it is for (a trip, a home, a couple, an event, a project, something else), from the start or later. That decides which categories its expenses are offered and in what order; an expense keeps its category when the group changes what it is for.
- **Categories and notes.** Every expense has a category ("other" until the person says) and may carry a note of several lines.
- **Expenses that come back.** An expense can come back every week, or every month on its day of the month (the 31st falls on a short month's last day and returns to the 31st). When it is due, the server writes the next one down with the same split and passes the repeat on to it, so changing or deleting the newest changes or stops what follows. The server looks when it starts, every hour, and right after an expense is written. One dated so far back that it would already be due 24 times is refused.
- **A budget.** A group may say what it means to spend at most. The summary shows how much of it is spent, in green, amber from 75%, and red once over, always with the number.
- **Summary.** What was spent in all, by category and per person (paid, and their part), with the largest expense; it can be sent as a message through the phone's sharing.
- **Spreadsheet.** Everything written down downloads as a CSV file: one row per expense and payment, oldest first, with what each member owed.

Known limit: "today" for an expense that comes back is the day in universal time, so it can show up some hours before or after midnight where the group lives.

## Phase 6: Polish

Done:

- Password reset by mail: a single-use link that works for 30 minutes, sent over SMTP, in the account's language. The answer
  never says whether an address has an account.
- Installing the app: an install button where the browser offers one, the steps to follow where it does not, and a notice
  when a newer version is ready.
- An accessibility pass: text contrast of at least 4.5 to 1 on every fill, a page title per screen, focus that follows
  navigation, and type-to-jump in the drawn select.
- Import from Splitwise: a group's exported spreadsheet becomes expenses and payments, with each person matched to a member.
  Rows in another currency or paid by more than one person are left out and counted.

- Pictures: an account wears one, shrunk on the device to a small square before it is sent, and the people of its groups
  see it beside the name. Each picture is fetched from `/api/avatars/<key>` by signed-in devices; a new picture gets a new
  key, so a device keeps what it fetched. With no picture, or with no signal, a person's initials stand in.

- Notifications: a device that turns them on is told when someone else adds an expense to one of its groups, or writes
  down a payment it is part of, in its reader's language; pressing the notice opens the group. A device hears only while
  it stays signed in, an account is told on at most ten devices, and what a Splitwise import brings in tells nobody. On
  an iPhone the app has to be on the home screen first.

- Passkeys: an account adds up to ten, each after typing its password, and signs in with any of them from the way in,
  behind the device's fingerprint, face or screen lock. The server checks the browser's ceremony itself (WebAuthn, keys
  ES256 and RS256, no library). Choosing a new password with a mailed link removes them all; changing it knowing the old
  one keeps them.

Every item of this phase is done.
