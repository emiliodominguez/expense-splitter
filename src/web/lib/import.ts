import { type Category, type Currency, currencyDecimals, type ExpenseInput, type PaymentInput } from "#contracts/groups";
import { limits } from "#contracts/limits";

/**
 * Read comma-separated text as a table. Cells may be quoted, and a quoted cell may hold commas, line breaks and doubled
 * quotes.
 *
 * @param text - The file's text.
 * @returns Its rows, each a list of cells. Lines with nothing in them are left out.
 */
export function parseCsv(text: string): readonly (readonly string[])[] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;

	/**
	 * Close the row being read and keep it, unless it is an empty line.
	 */
	function endRow(): void {
		row.push(cell);
		cell = "";

		if (row.length > 1 || row[0] !== "") {
			rows.push(row);
		}

		row = [];
	}

	// A file saved by a spreadsheet may start with a mark that is not part of its first cell.
	const body = text.startsWith("\uFEFF") ? text.slice(1) : text;

	for (let index = 0; index < body.length; index += 1) {
		const character = body.charAt(index);

		if (quoted) {
			if (character !== '"') {
				cell += character;
			} else if (body.charAt(index + 1) === '"') {
				cell += '"';
				index += 1;
			} else {
				quoted = false;
			}
		} else if (character === '"') {
			quoted = true;
		} else if (character === ",") {
			row.push(cell);
			cell = "";
		} else if (character === "\n") {
			endRow();
		} else if (character !== "\r") {
			cell += character;
		}
	}

	endRow();

	return rows;
}

/**
 * An expense read from another app: who paid, and what part of it each person had. People are named by their place in
 * the file's list of people.
 */
export interface ImportedExpense {
	readonly kind: "expense";
	readonly day: string;
	readonly description: string;
	readonly category: Category;
	readonly amount: bigint;
	readonly paidBy: number;
	readonly shares: readonly { readonly person: number; readonly amount: bigint }[];
}

/**
 * A payment between two people read from another app.
 */
export interface ImportedPayment {
	readonly kind: "payment";
	readonly day: string;
	readonly amount: bigint;
	readonly from: number;
	readonly to: number;
}

export type ImportedEntry = ImportedExpense | ImportedPayment;

/**
 * Why a row of the file is left out: it is in another currency than the group's; more than one person paid, which the
 * file does not say how; or it cannot be read as an expense at all.
 */
export type SkipReason = "other-currency" | "several-payers" | "unreadable";

/**
 * A row that is left out, by its line in the file.
 */
export interface Skipped {
	readonly line: number;
	readonly description: string;
	readonly reason: SkipReason;
}

/**
 * What a file holds that can be brought into a group.
 */
export interface ImportPlan {
	readonly people: readonly string[];
	readonly entries: readonly ImportedEntry[];
	readonly skipped: readonly Skipped[];
}

// The columns every row of a Splitwise export starts with; each further column is one person.
const fixedColumns = 5;
const dayShape = /^\d{4}-\d{2}-\d{2}$/u;

// What Splitwise calls a payment between two people, in the languages it exports in.
const paymentWords = new Set(["payment", "pago", "pagamento", "paiement", "zahlung"]);

// Splitwise's categories, by the words they are made of, as this app's own.
const categoryWords: readonly (readonly [RegExp, Category])[] = [
	[/grocer|supermerc|mercado/u, "groceries"],
	[/dining|restaurant|food|comida|restaur/u, "food"],
	[/liquor|\bbar\b|drink|bebida/u, "drinks"],
	[/medical|health|salud|médic|saúde/u, "health"],
	[/service|insurance|\btax(?:es)?\b|education|childcare|servicio|seguro|impuesto/u, "services"],
	[/taxi|\bbus\b|\btrain\b|\bcar\b|\bgas\b|fuel|parking|plane|bicycle|transport|nafta|combustible|peaje/u, "transport"],
	[/hotel|lodging|hospedaje|alojamiento/u, "lodging"],
	[/\brent\b|mortgage|alquiler|aluguel/u, "rent"],
	[/electric|water|heat|internet|phone|\btv\b|trash|utilit|\bluz\b|\bagua\b|teléfono/u, "utilities"],
	[/household|furniture|maintenance|cleaning|\bpets?\b|hogar|limpieza|mascota/u, "household"],
	[/entertain|movie|music|sport|games?\b|cine|música|entreten/u, "fun"],
	[/cloth|electronics|shopping|ropa|compras/u, "shopping"],
	[/gift|regalo|presente/u, "gifts"],
	[/suppl|insumo/u, "supplies"],
];

/**
 * The category of this app that another app's category comes closest to.
 *
 * @param text - The category as the file names it.
 * @returns The category, or `other` when nothing fits.
 */
function categoryOf(text: string): Category {
	const lowered = text.toLocaleLowerCase();

	const match = categoryWords.find(function fits([words]) {
		return words.test(lowered);
	});

	return match ? match[1] : "other";
}

/**
 * Read an amount written with a decimal point as a count of the currency's smallest unit. An amount with more decimals
 * than the currency has is not rounded: it is not read.
 *
 * @param text - The amount, as `12.50` or `-3`.
 * @param decimals - How many decimals the currency writes.
 * @returns The count, or nothing when the text is not such an amount.
 */
export function minorUnitsOf(text: string, decimals: number): bigint | undefined {
	const match = /^(-?)(\d{1,13})(?:\.(\d+))?$/u.exec(text.trim());

	if (!match) {
		return undefined;
	}

	const [, sign = "", whole = "", written = ""] = match;
	const kept = written.slice(0, decimals).padEnd(decimals, "0");

	if (/[1-9]/u.test(written.slice(decimals))) {
		return undefined;
	}

	const value = BigInt(`${whole}${kept}`);

	return sign === "-" ? -value : value;
}

/**
 * What one row of the file says, once its cells are read.
 */
interface RowFacts {
	readonly day: string;
	readonly description: string;
	readonly category: string;
	readonly cost: bigint;
	readonly nets: readonly bigint[];
}

/**
 * Turn a row into an expense or a payment. Each person's column holds what they are owed for the row: what they paid
 * less their part. With one person paying, their part is the cost less what they are owed, and everyone else's part is
 * what they owe.
 *
 * @param row - The row's facts.
 * @returns The entry, or why the row is left out.
 */
function entryOf(row: RowFacts): ImportedEntry | SkipReason {
	const owed = row.nets.flatMap(function toOwed(net, person) {
		return net > 0n ? [person] : [];
	});

	const [payer, ...others] = owed;

	if (payer === undefined) {
		return "unreadable";
	}

	if (others.length > 0) {
		return "several-payers";
	}

	const total = row.nets.reduce(function add(sum, net) {
		return sum + net;
	}, 0n);

	if (total !== 0n || row.cost <= 0n) {
		return "unreadable";
	}

	const owing = row.nets.flatMap(function toOwing(net, person) {
		return net < 0n ? [{ person, amount: -net }] : [];
	});

	const [only, ...more] = owing;
	const paid = row.nets[payer] ?? 0n;

	if (paymentWords.has(row.category.trim().toLocaleLowerCase()) && only && more.length === 0 && paid === row.cost) {
		return { kind: "payment", day: row.day, amount: row.cost, from: payer, to: only.person };
	}

	const own = row.cost - paid;

	if (own < 0n) {
		return "unreadable";
	}

	return {
		kind: "expense",
		day: row.day,
		description: row.description.trim().slice(0, limits.descriptionMaxLength),
		category: categoryOf(row.category),
		amount: row.cost,
		paidBy: payer,
		shares: own > 0n ? [{ person: payer, amount: own }, ...owing] : owing,
	};
}

/**
 * Read a group's export from Splitwise: a heading, then one row per expense or payment with the date, a description, a
 * category, the cost, the currency and one column per person. The closing row with everyone's balance, which has no
 * cost, is left out without a word.
 *
 * @param text - The file's text.
 * @param currency - The currency of the group it is brought into.
 * @returns What the file holds, or nothing when it is not such an export.
 */
export function readSplitwise(text: string, currency: Currency): ImportPlan | undefined {
	const [heading, ...rows] = parseCsv(text);

	if (!heading || heading.length <= fixedColumns) {
		return undefined;
	}

	const people = heading.slice(fixedColumns).map(function trim(name) {
		return name.trim();
	});

	if (people.includes("") || new Set(people).size !== people.length) {
		return undefined;
	}

	const decimals = currencyDecimals[currency];
	const entries: ImportedEntry[] = [];
	const skipped: Skipped[] = [];

	for (const [index, cells] of rows.entries()) {
		const [day = "", description = "", category = "", cost = "", rowCurrency = ""] = cells;
		// The heading is the file's first line.
		const line = index + 2;

		if (cost.trim() !== "") {
			const nets = people.map(function netOf(_person, person) {
				return minorUnitsOf(cells[fixedColumns + person] ?? "", decimals);
			});

			const amount = minorUnitsOf(cost, decimals);

			const read = nets.filter(function isRead(net) {
				return net !== undefined;
			});

			let outcome: ImportedEntry | SkipReason = "unreadable";

			if (rowCurrency.trim().toUpperCase() !== currency) {
				outcome = "other-currency";
			} else if (dayShape.test(day.trim()) && amount !== undefined && read.length === people.length) {
				outcome = entryOf({ day: day.trim(), description, category, cost: amount, nets: read });
			}

			if (typeof outcome === "string" || (outcome.kind === "expense" && outcome.description === "")) {
				skipped.push({ line, description: description.trim(), reason: typeof outcome === "string" ? outcome : "unreadable" });
			} else {
				entries.push(outcome);
			}
		}
	}

	return { people, entries, skipped };
}

/**
 * One call that brings an entry into a group.
 */
export type ImportCall =
	| {
			readonly name: "expenses/add";
			readonly input: { readonly operationId: string; readonly groupId: string; readonly expense: ExpenseInput; readonly quiet: true };
	  }
	| {
			readonly name: "payments/add";
			readonly input: { readonly operationId: string; readonly groupId: string; readonly payment: PaymentInput; readonly quiet: true };
	  };

/**
 * The calls that bring a file's entries into a group, oldest first. Each carries the operation it was given, so sending
 * the list again after a cut adds nothing twice.
 *
 * @param plan - What the file holds.
 * @param groupId - The group.
 * @param memberOf - The group's member each of the file's people is, by their place in the file.
 * @param operationOf - The operation that names each entry, by its place in the plan.
 * @returns The calls, or nothing when a person has no member.
 */
export function importCalls(
	plan: ImportPlan,
	groupId: string,
	memberOf: readonly (string | undefined)[],
	operationOf: readonly string[],
): readonly ImportCall[] | undefined {
	const calls: { readonly day: string; readonly call: ImportCall }[] = [];

	for (const [index, entry] of plan.entries.entries()) {
		const operationId = operationOf[index];

		if (operationId === undefined) {
			return undefined;
		}

		if (entry.kind === "payment") {
			const from = memberOf[entry.from];
			const to = memberOf[entry.to];

			if (from === undefined || to === undefined) {
				return undefined;
			}

			calls.push({
				day: entry.day,
				call: {
					name: "payments/add",
					input: { operationId, groupId, payment: { from, to, amount: String(entry.amount), day: entry.day }, quiet: true },
				},
			});
		} else {
			const paidBy = memberOf[entry.paidBy];
			const entries: { member: string; amount: string }[] = [];

			for (const share of entry.shares) {
				const member = memberOf[share.person];

				if (member === undefined) {
					return undefined;
				}

				entries.push({ member, amount: String(share.amount) });
			}

			if (paidBy === undefined) {
				return undefined;
			}

			calls.push({
				day: entry.day,
				call: {
					name: "expenses/add",
					input: {
						operationId,
						groupId,
						expense: {
							description: entry.description,
							amount: String(entry.amount),
							original: null,
							paidBy,
							day: entry.day,
							split: { kind: "exact", entries },
							category: entry.category,
							note: null,
							repeats: null,
						},
						quiet: true,
					},
				},
			});
		}
	}

	return calls
		.toSorted(function byDay(left, right) {
			return left.day.localeCompare(right.day);
		})
		.map(function toCall(item) {
			return item.call;
		});
}
