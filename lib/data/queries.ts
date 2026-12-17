import "server-only";

import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "@/lib/db/client";
import { expenseShares, expenses, members, settlements, trips } from "@/lib/db/schema";
import type { TripBundle, TripExpense, TripInfo, TripMember } from "@/lib/domain/summary";

/**
 * Trip row enriched for list views.
 */
export interface TripListItem extends TripInfo {
    members: TripMember[];
    total: number;
    expenseCount: number;
}

/**
 * Lists every trip, newest first, with members and spend totals. Two queries total,
 * regardless of trip count.
 *
 * @returns Trips for the home screen and the sidebar switcher.
 */
export const listTrips = cache(async function listTrips(): Promise<TripListItem[]> {
    const db = getDb();
    const [tripRows, memberRows, totals] = await Promise.all([
        db.select().from(trips).orderBy(desc(trips.createdAt)),
        db.select().from(members).orderBy(asc(members.position)),
        db
            .select({ tripId: expenses.tripId, total: sql<number>`coalesce(sum(${expenses.amount}), 0)`, count: sql<number>`count(*)` })
            .from(expenses)
            .groupBy(expenses.tripId),
    ]);

    const membersByTrip = new Map<string, TripMember[]>();

    for (const row of memberRows) {
        const list = membersByTrip.get(row.tripId) ?? [];

        list.push({ id: row.id, name: row.name, tone: row.tone });
        membersByTrip.set(row.tripId, list);
    }

    const totalsByTrip = new Map(
        totals.map(function entry(row) {
            return [row.tripId, row] as const;
        }),
    );

    return tripRows.map(function toListItem(row) {
        const totalsRow = totalsByTrip.get(row.id);

        return {
            ...toTripInfo(row),
            members: membersByTrip.get(row.id) ?? [],
            total: Number(totalsRow?.total ?? 0),
            expenseCount: Number(totalsRow?.count ?? 0),
        };
    });
});

/**
 * Loads a trip with all its members, expenses (with shares) and settlements.
 * Memoised per request so layouts and pages share one round-trip.
 *
 * @param tripId - Trip to load.
 * @returns The bundle, or `null` when the trip does not exist.
 */
export const getTripBundle = cache(async function getTripBundle(tripId: string): Promise<TripBundle | null> {
    const db = getDb();
    const [tripRow] = await db.select().from(trips).where(eq(trips.id, tripId)).limit(1);

    if (!tripRow) return null;

    const [memberRows, expenseRows, settlementRows] = await Promise.all([
        db.select().from(members).where(eq(members.tripId, tripId)).orderBy(asc(members.position)),
        db.select().from(expenses).where(eq(expenses.tripId, tripId)).orderBy(desc(expenses.spentOn), desc(expenses.createdAt)),
        db.select().from(settlements).where(eq(settlements.tripId, tripId)).orderBy(desc(settlements.createdAt)),
    ]);

    const expenseIds = expenseRows.map(function toId(row) {
        return row.id;
    });
    const shareRows = expenseIds.length ? await db.select().from(expenseShares).where(inArray(expenseShares.expenseId, expenseIds)) : [];
    const memberOrder = new Map(
        memberRows.map(function entry(row, index) {
            return [row.id, index] as const;
        }),
    );
    const sharesByExpense = new Map<string, TripExpense["shares"]>();

    for (const share of shareRows) {
        const list = sharesByExpense.get(share.expenseId) ?? [];

        list.push({ memberId: share.memberId, amount: share.amount });
        sharesByExpense.set(share.expenseId, list);
    }

    /**
     * Orders shares by member position so equal-split remainders render predictably.
     * @param left - First share.
     * @param right - Second share.
     * @returns Comparator result.
     */
    function byMemberPosition(left: { memberId: string }, right: { memberId: string }): number {
        return (memberOrder.get(left.memberId) ?? 0) - (memberOrder.get(right.memberId) ?? 0);
    }

    return {
        trip: toTripInfo(tripRow),
        members: memberRows.map(function toMember(row) {
            return { id: row.id, name: row.name, tone: row.tone };
        }),
        expenses: expenseRows.map(function toExpense(row) {
            return {
                id: row.id,
                title: row.title,
                amount: row.amount,
                category: row.category,
                paidById: row.paidById,
                splitMode: row.splitMode,
                spentOn: row.spentOn,
                note: row.note,
                createdAt: row.createdAt,
                shares: (sharesByExpense.get(row.id) ?? []).sort(byMemberPosition),
            };
        }),
        settlements: settlementRows.map(function toSettlement(row) {
            return { id: row.id, fromMemberId: row.fromMemberId, toMemberId: row.toMemberId, amount: row.amount, createdAt: row.createdAt };
        }),
    };
});

/**
 * Maps a trip row to the UI shape.
 * @param row - Database row.
 * @returns Trip info.
 */
function toTripInfo(row: typeof trips.$inferSelect): TripInfo {
    return {
        id: row.id,
        name: row.name,
        emoji: row.emoji,
        cover: row.cover,
        currency: row.currency,
        startDate: row.startDate,
        endDate: row.endDate,
        budget: row.budget,
        createdAt: row.createdAt,
    };
}
