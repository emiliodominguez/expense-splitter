# Design

How Amigastos looks and behaves. A change to the identity is recorded here in the same change.

## Principles

- **Money first.** The number a person cares about (what they owe, what they are owed) is the largest thing on the screen. Everything else supports it.
- **One thumb.** Adding an expense is the most common action and is reachable with one hand on a phone, in as few steps as the split allows.
- **Calm, not corporate.** Talking about money with friends is awkward enough. Plain words, no alarm colors for ordinary debts, no guilt.
- **Any occasion.** Nothing in the interface assumes a trip. A group can be a flat, a dinner, a gift, a couple.

## Rules

- Hairlines and flat fills. No rounded boxes outlined with colored borders.
- Text and meaning colors keep a contrast of at least 4.5 to 1 on the surface and on both fills. Check a new color against all three before adding it.
- Color only for meaning: good (owed to you, well within a budget), middling (close to a budget), bad (you owe, a problem, over a budget), and focus. A colored number always shows the number and a word or sign beside the color.
- Custom controls: a select is a button plus listbox enhancing a hidden native select; checkboxes and radios are drawn with `appearance: none`.
- Icons, checks, carets and separators are SVG.
- Amounts use tabular figures so columns align.
- Light and dark follow the system; both are designed, neither is an afterthought.
- Motion is short and optional: it stops under `prefers-reduced-motion`.
- Every screen works at 320, 390, 768, 1024 and 1440 px wide with no horizontal overflow.
- Keyboard focus is always visible.

## Identity

- **Type.** Fraunces (variable, self-hosted) for the things that carry feeling: the app's name, headings and the big balance. The system interface font for everything else, so forms and lists read as native. Two families, no more.
- **Palette.** Warm paper neutrals: a surface, two fills and a hairline. Buttons are ink on paper (and paper on ink in the dark), never a brand color. Green, amber and red appear only on amounts, a budget and problems.
- **Shape.** Flat fills with a small radius on controls. Lists are separated by hairlines. Nothing has a shadow except what floats over the page.
- **Layout.** One column on a phone, with the group's sections behind a segmented control. From 1024 px the three sections (activity, balances, people) sit side by side.
- **Tasks open in sheets.** Adding an expense, recording a payment and editing a person rise from the bottom on a phone and sit centered on larger screens. They are native modal dialogs: Escape and a press outside dismiss them.
- **Without signal, say so once and keep working.** A screen showing the device's saved copy carries one quiet notice. What was added without signal sits at the top of the activity as waiting, never mixed into the balances, and a refusal is shown in red with its reason and a way to discard it.
- **Another currency is one more field, not another mode.** Picking a currency beside the amount brings up the rate, with the group's last one filled in; under it the form says what the expense cost the group. Lists show what was paid in its own currency as a detail, and the group's currency as the amount.
- **A bill is typed the way it is printed.** One line after another, each with what it was, what it cost and who had it. The form says what is left beyond the lines and that it is spread in proportion; it never asks for the tip as a separate number.
- **The summary lives with the balances.** Under who pays whom: what was spent, the budget as a flat bar with its percentage in words, categories as bars against the largest one, and a small table of what each person paid and owed. Bars are drawn in SVG and say nothing to a screen reader; the numbers beside them do.
- **Coming back is one choice, not a schedule screen.** An expense says never, every week or every month. The list marks the one that will come back next.
- **Amounts are typed freely.** `12,50`, `12.50` and `1.234,50` all read the way the person meant; an amount that cannot be read is said so, never guessed.

## Tokens

Every literal lives in `src/web/styles/tokens`: color in `_color.scss`, size and type in `_scale.scss`. Breakpoints are Sass values in `styles/_breakpoints.scss`. Stylelint rejects literals anywhere else.
