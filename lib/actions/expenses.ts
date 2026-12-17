"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { expenseShares, expenses, members, trips } from "@/lib/db/schema";
import { isCategoryId } from "@/lib/domain/categories";
import { createId } from "@/lib/domain/ids";
import { buildEqualShares, buildExactShares, type SplitResult } from "@/lib/domain/ledger";
import { parseAmount } from "@/lib/domain/money";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { formError, isIsoDate, readString, readStrings, type FormState } from "./form-state";

/**
 * Longest accepted expense title.
 */
const MAX_TITLE_LENGTH = 80;

/**
 * Longest accepted note.
 */
const MAX_NOTE_LENGTH = 280;

/**
 * Maps split validation failures to user-facing messages.
 */
const SPLIT_ERRORS: Record<Extract<SplitResult, { ok: false }>["reason"], MessageKey> = {
    "no-participants": "errors.participants",
    mismatch: "errors.mismatch",
    "invalid-amount": "errors.amount",
};

/**
 * Creates or updates an expense and its shares atomically.
 *
 * Form fields: `title`, `amount`, `category`, `paidById`, `spentOn`, `note`, `splitMode`
 * (`equal` | `exact`), repeated `participant`, and `share:<memberId>` for exact splits.
 *
 * @param tripId - Trip (bound).
 * @param expenseId - Expense to update, or `null` to create (bound).
 * @param _previous - Previous form state (unused).
 * @param formData - Submitted form data.
 * @returns An error state; on success it redirects to the expense list.
 */
export async function saveExpense(tripId: string, expenseId: string | null, _previous: FormState, formData: FormData): Promise<FormState> {
    const db = getDb();
    const [trip] = await db.select({ currency: trips.currency }).from(trips).where(eq(trips.id, tripId)).limit(1);

    if (!trip) return formError("errors.notFound");

    const memberRows = await db.select({ id: members.id }).from(members).where(eq(members.tripId, tripId)).orderBy(members.position);
    const memberIds = memberRows.map(function toId(row) {
        return row.id;
    });
    const isMember = new Set(memberIds);

    const title = readString(formData, "title").slice(0, MAX_TITLE_LENGTH);
    const amount = parseAmount(readString(formData, "amount"), trip.currency);
    const category = readString(formData, "category");
    const paidById = readString(formData, "paidById");
    const spentOn = readString(formData, "spentOn");
    const note = readString(formData, "note").slice(0, MAX_NOTE_LENGTH) || null;
    const splitMode = readString(formData, "splitMode") === "exact" ? "exact" : "equal";

    if (amount === null) return formError("errors.amount", { amount: "errors.amount" });
    if (!title) return formError("errors.title", { title: "errors.title" });
    if (!isMember.has(paidById)) return formError("errors.payer", { paidById: "errors.payer" });
    if (!isIsoDate(spentOn)) return formError("errors.date", { spentOn: "errors.date" });

    // Keep member order regardless of submission order so remainders land deterministically.
    const chosen = new Set(readStrings(formData, "participant"));
    const participants = memberIds.filter(function isChosen(memberId) {
        return chosen.has(memberId);
    });

    const split =
        splitMode === "equal"
            ? buildEqualShares(amount, participants)
            : buildExactShares(
                  amount,
                  participants.map(function toShare(memberId) {
                      return { memberId, amount: parseAmount(readString(formData, `share:${memberId}`) || "0", trip.currency) ?? 0 };
                  }),
              );

    if (!split.ok) return formError(SPLIT_ERRORS[split.reason], { split: SPLIT_ERRORS[split.reason] });

    const id = expenseId ?? createId();
    const values = { title, amount, category: isCategoryId(category) ? category : "other", paidById, spentOn, note, splitMode } as const;
    const shareRows = split.shares.map(function toRow(share) {
        return { expenseId: id, memberId: share.memberId, amount: share.amount };
    });

    if (expenseId) {
        const [existing] = await db
            .select({ id: expenses.id })
            .from(expenses)
            .where(and(eq(expenses.id, expenseId), eq(expenses.tripId, tripId)))
            .limit(1);

        if (!existing) return formError("errors.notFound");

        await db.batch([
            db.update(expenses).set(values).where(eq(expenses.id, expenseId)),
            db.delete(expenseShares).where(eq(expenseShares.expenseId, expenseId)),
            db.insert(expenseShares).values(shareRows),
        ]);
    } else {
        await db.batch([db.insert(expenses).values({ id, tripId, ...values }), db.insert(expenseShares).values(shareRows)]);
    }

    revalidatePath("/");
    revalidatePath(`/trips/${tripId}`, "layout");
    redirect(`/trips/${tripId}/expenses`);
}

/**
 * Deletes an expense and its shares.
 * @param tripId - Trip (bound).
 * @param expenseId - Expense to delete (bound).
 */
export async function deleteExpense(tripId: string, expenseId: string): Promise<void> {
    const db = getDb();
    const [existing] = await db
        .select({ id: expenses.id })
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tripId, tripId)))
        .limit(1);

    if (existing) {
        await db.batch([db.delete(expenseShares).where(eq(expenseShares.expenseId, expenseId)), db.delete(expenses).where(eq(expenses.id, expenseId))]);
    }

    revalidatePath("/");
    revalidatePath(`/trips/${tripId}`, "layout");
    redirect(`/trips/${tripId}/expenses`);
}
