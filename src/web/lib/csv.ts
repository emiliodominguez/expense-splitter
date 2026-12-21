import { currencyDecimals, type GroupDto } from "#contracts/groups";
import type { Translator } from "#locales/translator";

import { memberName } from "./members";
import { toDecimal } from "./money";

// A spreadsheet runs a cell that starts with one of these as a formula.
const formulaStart = /^[=+\-@\t\r]/u;

/**
 * One cell of a table, as comma-separated text holds it: quoted when it has a comma, a quote or a line break, and
 * never something a spreadsheet would run as a formula.
 *
 * @param text - What the cell says.
 * @returns The cell.
 */
function cell(text: string): string {
	const inert = formulaStart.test(text) ? `'${text}` : text;

	return /[",\r\n]/u.test(inert) ? `"${inert.replaceAll('"', '""')}"` : inert;
}

/**
 * A table as comma-separated text a spreadsheet opens.
 *
 * @param rows - The rows, each a list of cells.
 * @returns The text, one row per line.
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
	return rows
		.map(function toLine(row) {
			return row.map(cell).join(",");
		})
		.join("\r\n");
}

/**
 * Everything a group wrote down as a table: a heading, then one row per expense and per payment, oldest first, with
 * what each member owed of every expense. Amounts are plain decimals with a point, whatever the language.
 *
 * @param t - The translator, for the headings and the words in the cells.
 * @param group - The group.
 * @returns The rows.
 */
export function ledgerRows(t: Translator, group: GroupDto): readonly (readonly string[])[] {
	const decimals = currencyDecimals[group.currency];

	/**
	 * An amount of the group's currency as a plain decimal.
	 *
	 * @param amount - Minor units.
	 * @returns The decimal.
	 */
	function money(amount: string): string {
		return toDecimal(amount, decimals);
	}

	const heading = [
		t("export.day"),
		t("export.kind"),
		t("export.description"),
		t("export.category"),
		t("export.amount"),
		t("export.currency"),
		t("export.paid-by"),
		t("export.paid-to"),
		t("export.original-amount"),
		t("export.original-currency"),
		t("export.note"),
		...group.members.map(function toHeading(member) {
			return member.name;
		}),
	];

	const expenses = group.expenses.map(function toRow(expense) {
		const shares = new Map(
			expense.shares.map(function entry(share) {
				return [share.member, share.amount];
			}),
		);

		return {
			day: expense.day,
			cells: [
				expense.day,
				t("export.expense"),
				expense.description,
				t(`categories.${expense.category}`),
				money(expense.amount),
				group.currency,
				memberName(group, expense.paidBy),
				"",
				expense.original ? toDecimal(expense.original.amount, currencyDecimals[expense.original.currency]) : "",
				expense.original?.currency ?? "",
				expense.note ?? "",
				...group.members.map(function toShare(member) {
					return money(shares.get(member.id) ?? "0");
				}),
			],
		};
	});

	const payments = group.payments.map(function toRow(payment) {
		return {
			day: payment.day,
			cells: [
				payment.day,
				t("export.payment"),
				"",
				"",
				money(payment.amount),
				group.currency,
				memberName(group, payment.from),
				memberName(group, payment.to),
				"",
				"",
				"",
				...group.members.map(function blank() {
					return "";
				}),
			],
		};
	});

	// Each list arrives newest first; reversed and then sorted by day, a stable sort leaves each day in the order written.
	const rows = [...expenses.toReversed(), ...payments.toReversed()].toSorted(function oldestFirst(left, right) {
		return left.day.localeCompare(right.day);
	});

	return [
		heading,
		...rows.map(function cellsOf(row) {
			return row.cells;
		}),
	];
}

const releaseAfterMs = 60_000;

/**
 * Hand the person a file to keep.
 *
 * @param name - What the file is called.
 * @param text - What it holds.
 */
export function download(name: string, text: string): void {
	// The mark at the start tells a spreadsheet the text is UTF-8, so accents survive.
	const address = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }));
	const link = document.createElement("a");

	link.href = address;
	link.download = name;
	link.click();

	// Some browsers start the download after this returns, and need the address until then.
	setTimeout(function release() {
		URL.revokeObjectURL(address);
	}, releaseAfterMs);
}
