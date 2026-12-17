"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getTripBundle } from "@/lib/data/queries";
import { getDb } from "@/lib/db/client";
import { settlements } from "@/lib/db/schema";
import { createId } from "@/lib/domain/ids";
import { summarizeTrip } from "@/lib/domain/summary";
import { readString } from "./form-state";

/**
 * Invalidates every page that renders trip data.
 * @param tripId - Trip that changed.
 */
function revalidateTrip(tripId: string): void {
    revalidatePath("/");
    revalidatePath(`/trips/${tripId}`, "layout");
}

/**
 * Records one suggested transfer as paid.
 *
 * The client only names the pair; the amount is recomputed server-side from the current
 * ledger so a stale page can never over- or under-pay.
 *
 * @param tripId - Trip (bound).
 * @param formData - `from` and `to` member ids.
 */
export async function recordTransfer(tripId: string, formData: FormData): Promise<void> {
    const from = readString(formData, "from");
    const to = readString(formData, "to");
    const bundle = await getTripBundle(tripId);

    if (!bundle) return;

    const transfer = summarizeTrip(bundle).transfers.find(function matches(candidate) {
        return candidate.fromMemberId === from && candidate.toMemberId === to;
    });

    if (transfer) {
        await getDb().insert(settlements).values({ id: createId(), tripId, fromMemberId: from, toMemberId: to, amount: transfer.amount });
    }

    revalidateTrip(tripId);
}

/**
 * Records every currently suggested transfer as paid, atomically.
 * @param tripId - Trip (bound).
 */
export async function settleAll(tripId: string): Promise<void> {
    const bundle = await getTripBundle(tripId);

    if (!bundle) return;

    const { transfers } = summarizeTrip(bundle);

    if (transfers.length) {
        const db = getDb();

        await db.insert(settlements).values(
            transfers.map(function toRow(transfer) {
                return { id: createId(), tripId, fromMemberId: transfer.fromMemberId, toMemberId: transfer.toMemberId, amount: transfer.amount };
            }),
        );
    }

    revalidateTrip(tripId);
}

/**
 * Deletes a recorded settlement.
 * @param tripId - Trip (bound).
 * @param settlementId - Settlement to remove (bound).
 */
export async function undoSettlement(tripId: string, settlementId: string): Promise<void> {
    await getDb()
        .delete(settlements)
        .where(and(eq(settlements.id, settlementId), eq(settlements.tripId, tripId)));

    revalidateTrip(tripId);
}
