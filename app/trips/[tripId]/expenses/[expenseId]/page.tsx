import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { ExpenseForm } from "@/components/trip/ExpenseForm";
import { deleteExpense, saveExpense } from "@/lib/actions/expenses";
import { getTripContext } from "@/lib/data/trip-context";
import { toInputValue } from "@/lib/domain/money";
import { getI18n } from "@/lib/i18n/server";

/**
 * Route props.
 */
interface EditExpenseProps {
    params: Promise<{ tripId: string; expenseId: string }>;
}

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("expenseForm.titleEdit") };
}

/**
 * Edit expense page.
 * @param props - Route props.
 * @returns The page.
 */
export default async function EditExpensePage(props: EditExpenseProps): Promise<ReactNode> {
    const { tripId, expenseId } = await props.params;
    const [context, { t }] = await Promise.all([getTripContext(tripId), getI18n()]);
    const expense = context.expenses.find(function matches(candidate) {
        return candidate.id === expenseId;
    });

    if (!expense) notFound();

    const currency = context.trip.currency;

    return (
        <>
            <PageHeading title={t("expenseForm.titleEdit")} back={{ href: `/trips/${tripId}/expenses`, label: t("common.back") }} />
            <ExpenseForm
                currency={currency}
                members={context.members}
                viewerId={context.viewer?.id ?? null}
                action={saveExpense.bind(null, tripId, expenseId)}
                deleteAction={deleteExpense.bind(null, tripId, expenseId)}
                initial={{
                    title: expense.title,
                    amount: toInputValue(expense.amount, currency),
                    category: expense.category,
                    paidById: expense.paidById,
                    spentOn: expense.spentOn,
                    note: expense.note ?? "",
                    splitMode: expense.splitMode,
                    participants: expense.shares.map(function toId(share) {
                        return share.memberId;
                    }),
                    exact: Object.fromEntries(
                        expense.shares.map(function toEntry(share) {
                            return [share.memberId, toInputValue(share.amount, currency)];
                        }),
                    ),
                }}
            />
        </>
    );
}
