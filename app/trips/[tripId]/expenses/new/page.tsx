import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { ExpenseForm } from "@/components/trip/ExpenseForm";
import { saveExpense } from "@/lib/actions/expenses";
import { getTripContext } from "@/lib/data/trip-context";
import { getI18n } from "@/lib/i18n/server";

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("expenseForm.titleNew") };
}

/**
 * Picks a sensible default date: today, clamped into the trip's date range.
 * @param start - Trip start date.
 * @param end - Trip end date.
 * @returns ISO date.
 */
function defaultDate(start: string | null, end: string | null): string {
    const today = new Date().toISOString().slice(0, 10);

    if (start && today < start) return start;
    if (end && today > end) return end;

    return today;
}

/**
 * New expense page.
 * @param props - Route props.
 * @param props.params - Route params.
 * @returns The page.
 */
export default async function NewExpensePage(props: { params: Promise<{ tripId: string }> }): Promise<ReactNode> {
    const { tripId } = await props.params;
    const [context, { t }] = await Promise.all([getTripContext(tripId), getI18n()]);

    return (
        <>
            <PageHeading title={t("expenseForm.titleNew")} back={{ href: `/trips/${tripId}`, label: t("common.back") }} />
            <ExpenseForm
                currency={context.trip.currency}
                members={context.members}
                viewerId={context.viewer?.id ?? null}
                action={saveExpense.bind(null, tripId, null)}
                initial={{
                    title: "",
                    amount: "",
                    category: "food",
                    paidById: context.viewer?.id ?? context.members[0]?.id ?? "",
                    spentOn: defaultDate(context.trip.startDate, context.trip.endDate),
                    note: "",
                    splitMode: "equal",
                    participants: context.members.map(function toId(member) {
                        return member.id;
                    }),
                    exact: {},
                }}
            />
        </>
    );
}
