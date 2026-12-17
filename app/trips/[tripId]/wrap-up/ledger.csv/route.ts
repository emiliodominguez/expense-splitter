import { getTripContext } from "@/lib/data/trip-context";
import { currencyExponent } from "@/lib/domain/money";
import { createTranslator } from "@/lib/i18n/translator";

/**
 * Escapes a CSV cell (RFC 4180) and neutralises spreadsheet formula injection.
 * @param value - Cell value.
 * @returns Escaped cell.
 */
function cell(value: string | number): string {
    const text = String(value);
    const safe = /^[=+\-@\t\r]/.test(text) && typeof value === "string" ? `'${text}` : text;

    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Formats minor units as a plain decimal for spreadsheets.
 * @param amount - Minor units.
 * @param exponent - Currency exponent.
 * @returns Decimal string.
 */
function decimal(amount: number, exponent: number): string {
    return (amount / 10 ** exponent).toFixed(exponent);
}

/**
 * Exports the trip ledger as CSV: one row per expense with a column per member's share,
 * followed by recorded payments.
 *
 * @param _request - Incoming request (unused).
 * @param context - Route context.
 * @param context.params - Route params.
 * @returns CSV download.
 */
export async function GET(_request: Request, context: { params: Promise<{ tripId: string }> }): Promise<Response> {
    const { tripId } = await context.params;
    const trip = await getTripContext(tripId);
    const { t } = createTranslator("en");
    const exponent = currencyExponent(trip.trip.currency);
    const memberNames = trip.members.map(function toName(member) {
        return member.name;
    });
    const rows: string[][] = [["Date", "Title", "Category", "Paid by", `Amount (${trip.trip.currency})`, "Split", ...memberNames, "Note"]];

    for (const expense of [...trip.expenses].reverse()) {
        const shares = new Map(
            expense.shares.map(function entry(share) {
                return [share.memberId, share.amount] as const;
            }),
        );

        rows.push([
            expense.spentOn,
            expense.title,
            t(`category.${expense.category}`),
            trip.memberById.get(expense.paidById)?.name ?? "",
            decimal(expense.amount, exponent),
            expense.splitMode,
            ...trip.members.map(function shareOf(member) {
                const share = shares.get(member.id);

                return share === undefined ? "" : decimal(share, exponent);
            }),
            expense.note ?? "",
        ]);
    }

    rows.push([]);
    rows.push(["Payments"]);
    rows.push(["Date", "From", "To", `Amount (${trip.trip.currency})`]);

    for (const settlement of [...trip.settlements].reverse()) {
        rows.push([
            settlement.createdAt.toISOString().slice(0, 10),
            trip.memberById.get(settlement.fromMemberId)?.name ?? "",
            trip.memberById.get(settlement.toMemberId)?.name ?? "",
            decimal(settlement.amount, exponent),
        ]);
    }

    const csv = rows
        .map(function toLine(row) {
            return row.map(cell).join(",");
        })
        .join("\r\n");
    const fileName = `${trip.trip.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "trip"}-ledger.csv`;

    return new Response(`\uFEFF${csv}\r\n`, {
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            "Cache-Control": "no-store",
        },
    });
}
