# Design

How Amigastos looks and behaves. A change to the identity is recorded here in the same change.

## Principles

- **Money first.** The number a person cares about (what they owe, what they are owed) is the largest thing on the screen. Everything else supports it.
- **One thumb.** Adding an expense is the most common action and is reachable with one hand on a phone, in as few steps as the split allows.
- **Calm, not corporate.** Talking about money with friends is awkward enough. Plain words, no alarm colors for ordinary debts, no guilt.
- **Any occasion.** Nothing in the interface assumes a trip. A group can be a flat, a dinner, a gift, a couple.

## Rules

- White cards on a gray page, set off by a soft shadow, with hairlines between the rows inside. No rounded boxes outlined with colored borders.
- Text and meaning colors keep a contrast of at least 4.5 to 1 on the page, on a card and on both fills; white keeps it on every part of the violet band. Check a new color against all of them before adding it.
- One brand color, violet, for the band a screen opens with, the main action and what is selected. Green, amber and red only for meaning: good (owed to you, well within a budget), middling (close to a budget), bad (you owe, a problem, over a budget). A colored number always shows the number and a word or sign beside the color. On the violet band the balance is white, and its word says which way it goes.
- Custom controls: a select is a button plus listbox enhancing a hidden native select; checkboxes and radios are drawn with `appearance: none`.
- Icons, checks, carets and separators are SVG.
- Amounts use tabular figures so columns align.
- Light and dark follow the system; both are designed, neither is an afterthought.
- Motion is short and optional: it stops under `prefers-reduced-motion`.
- Every screen works at 320, 390, 768, 1024 and 1440 px wide with no horizontal overflow.
- Keyboard focus is always visible.

## Identity

- **Type.** Inter (variable, self-hosted) for everything: bold and tight for the app's name, headings and the big balance, regular for the rest. One family.
- **Palette.** A cool gray page, white cards, and one violet. The violet runs as a gradient band across the top of every signed-in screen, holding the screen's title and, in a group, the balance. The main action is filled with it; other buttons are a pale tint of it. Green, amber and red appear only on amounts, a budget and problems.
- **Shape.** Generous radii: cards, fields and buttons are rounded, segmented controls are pills. Cards and fields carry a soft shadow; the main action casts a violet one.
- **Layout.** One column on a phone: the violet band, then the page rising over its foot with rounded shoulders, with the group's sections behind a segmented control. From 1024 px the activity sits beside a column that shows the balances or the people.
- **One thumb, literally.** On a phone the app's two places, groups and account, are tabs along the bottom, and a screen's main action (add an expense, new group) is a round violet button floating over the middle of them. From 768 px the tabs are gone and the action is an ordinary button on the band.
- **Tasks open in sheets.** Adding an expense, recording a payment and editing a person rise from the bottom on a phone and sit centered on larger screens. They are native modal dialogs: Escape and a press outside dismiss them.
- **Without signal, say so once and keep working.** A screen showing the device's saved copy carries one quiet notice. What was added without signal sits at the top of the activity as waiting, never mixed into the balances, and a refusal is shown in red with its reason and a way to discard it.
- **Another currency is one more field, not another mode.** Picking a currency beside the amount brings up the rate, with the group's last one filled in; under it the form says what the expense cost the group. Lists show what was paid in its own currency as a detail, and the group's currency as the amount.
- **A bill is typed the way it is printed.** One line after another, each with what it was, what it cost and who had it. The form says what is left beyond the lines and that it is spread in proportion; it never asks for the tip as a separate number.
- **The summary lives with the balances.** Under who pays whom: what was spent, the budget as a flat bar with its percentage in words, categories as bars against the largest one, and a small table of what each person paid and owed. Bars are drawn in SVG and say nothing to a screen reader; the numbers beside them do.
- **Coming back is one choice, not a schedule screen.** An expense says never, every week or every month. The list marks the one that will come back next.
- **Amounts are typed freely.** `12,50`, `12.50` and `1.234,50` all read the way the person meant; an amount that cannot be read is said so, never guessed.

## Tokens

Every literal lives in `src/web/styles/tokens`: color in `_color.scss`, size and type in `_scale.scss`. Breakpoints are Sass values in `styles/_breakpoints.scss`. Stylelint rejects literals anywhere else.
