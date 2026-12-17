import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { CategoryId } from "@/lib/domain/categories";
import type { CoverTheme } from "@/lib/domain/appearance";

/**
 * Trips are the top-level aggregate; everything else hangs off a trip.
 * Money columns are integers in the trip currency's minor unit.
 */
export const trips = sqliteTable(
    "trips",
    {
        id: text("id").primaryKey(),
        name: text("name").notNull(),
        emoji: text("emoji").notNull(),
        cover: text("cover").$type<CoverTheme>().notNull(),
        currency: text("currency").notNull(),
        /** ISO date (`YYYY-MM-DD`), optional. */
        startDate: text("start_date"),
        /** ISO date (`YYYY-MM-DD`), optional. */
        endDate: text("end_date"),
        /** Optional spending cap, minor units. */
        budget: integer("budget"),
        createdAt: integer("created_at", { mode: "timestamp_ms" })
            .notNull()
            .default(sql`(unixepoch('subsec') * 1000)`),
    },
    function tripConstraints(table) {
        return [
            check("trips_budget_positive", sql`${table.budget} IS NULL OR ${table.budget} > 0`),
            check("trips_dates_ordered", sql`${table.startDate} IS NULL OR ${table.endDate} IS NULL OR ${table.startDate} <= ${table.endDate}`),
        ];
    },
);

/**
 * Trip participants. There are no accounts: a member is a name scoped to a trip.
 */
export const members = sqliteTable(
    "members",
    {
        id: text("id").primaryKey(),
        tripId: text("trip_id")
            .notNull()
            .references(function tripRef() {
                return trips.id;
            }, { onDelete: "cascade" }),
        name: text("name").notNull(),
        /** Avatar colour slot, stable across renames/removals. */
        tone: integer("tone").notNull(),
        position: integer("position").notNull(),
        createdAt: integer("created_at", { mode: "timestamp_ms" })
            .notNull()
            .default(sql`(unixepoch('subsec') * 1000)`),
    },
    function memberConstraints(table) {
        return [uniqueIndex("members_trip_name_unique").on(table.tripId, sql`lower(${table.name})`), index("members_trip_idx").on(table.tripId)];
    },
);

/**
 * Expenses paid by one member and owed by one or more members (see `expenseShares`).
 */
export const expenses = sqliteTable(
    "expenses",
    {
        id: text("id").primaryKey(),
        tripId: text("trip_id")
            .notNull()
            .references(function tripRef() {
                return trips.id;
            }, { onDelete: "cascade" }),
        title: text("title").notNull(),
        amount: integer("amount").notNull(),
        category: text("category").$type<CategoryId>().notNull(),
        paidById: text("paid_by_id")
            .notNull()
            .references(function memberRef() {
                return members.id;
            }, { onDelete: "restrict" }),
        splitMode: text("split_mode").$type<"equal" | "exact">().notNull(),
        /** ISO date (`YYYY-MM-DD`). */
        spentOn: text("spent_on").notNull(),
        note: text("note"),
        createdAt: integer("created_at", { mode: "timestamp_ms" })
            .notNull()
            .default(sql`(unixepoch('subsec') * 1000)`),
    },
    function expenseConstraints(table) {
        return [
            check("expenses_amount_positive", sql`${table.amount} > 0`),
            check("expenses_split_mode", sql`${table.splitMode} IN ('equal', 'exact')`),
            index("expenses_trip_idx").on(table.tripId, table.spentOn),
        ];
    },
);

/**
 * Materialised split of an expense. Invariant (enforced in the write path):
 * `SUM(amount) = expenses.amount` for every expense.
 */
export const expenseShares = sqliteTable(
    "expense_shares",
    {
        expenseId: text("expense_id")
            .notNull()
            .references(function expenseRef() {
                return expenses.id;
            }, { onDelete: "cascade" }),
        memberId: text("member_id")
            .notNull()
            .references(function memberRef() {
                return members.id;
            }, { onDelete: "restrict" }),
        amount: integer("amount").notNull(),
    },
    function shareConstraints(table) {
        return [
            primaryKey({ columns: [table.expenseId, table.memberId] }),
            check("expense_shares_amount_non_negative", sql`${table.amount} >= 0`),
            index("expense_shares_member_idx").on(table.memberId),
        ];
    },
);

/**
 * Recorded repayments. Balances are always derived; nothing stores a running total.
 */
export const settlements = sqliteTable(
    "settlements",
    {
        id: text("id").primaryKey(),
        tripId: text("trip_id")
            .notNull()
            .references(function tripRef() {
                return trips.id;
            }, { onDelete: "cascade" }),
        fromMemberId: text("from_member_id")
            .notNull()
            .references(function memberRef() {
                return members.id;
            }, { onDelete: "restrict" }),
        toMemberId: text("to_member_id")
            .notNull()
            .references(function memberRef() {
                return members.id;
            }, { onDelete: "restrict" }),
        amount: integer("amount").notNull(),
        createdAt: integer("created_at", { mode: "timestamp_ms" })
            .notNull()
            .default(sql`(unixepoch('subsec') * 1000)`),
    },
    function settlementConstraints(table) {
        return [
            check("settlements_amount_positive", sql`${table.amount} > 0`),
            check("settlements_distinct_members", sql`${table.fromMemberId} <> ${table.toMemberId}`),
            index("settlements_trip_idx").on(table.tripId),
        ];
    },
);

export type TripRow = typeof trips.$inferSelect;
export type MemberRow = typeof members.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type ExpenseShareRow = typeof expenseShares.$inferSelect;
export type SettlementRow = typeof settlements.$inferSelect;
