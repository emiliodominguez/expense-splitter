"use server";

import { and, count, eq, inArray, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { expenseShares, expenses, members, settlements, trips } from "@/lib/db/schema";
import { AVATAR_TONES, isCoverTheme, TRIP_EMOJI, type CoverTheme } from "@/lib/domain/appearance";
import { createId } from "@/lib/domain/ids";
import { isValidCurrency, parseAmount } from "@/lib/domain/money";
import { COOKIE, COOKIE_MAX_AGE } from "@/lib/preferences";
import { formError, formSuccess, isIsoDate, nameKey, readString, readStrings, type FormState } from "./form-state";

/**
 * Longest accepted trip or member name.
 */
const MAX_NAME_LENGTH = 60;

/**
 * Fields shared by create and update.
 */
interface TripFields {
    name: string;
    emoji: string;
    cover: CoverTheme;
    currency: string;
    startDate: string | null;
    endDate: string | null;
    budget: number | null;
}

/**
 * Parses and validates the trip detail fields.
 * @param formData - Submitted form data.
 * @returns The validated fields or an error state.
 */
function parseTripFields(formData: FormData): { ok: true; fields: TripFields } | { ok: false; state: FormState } {
    const name = readString(formData, "name").slice(0, MAX_NAME_LENGTH);
    const emoji = readString(formData, "emoji");
    const cover = readString(formData, "cover");
    const currency = readString(formData, "currency").toUpperCase();
    const startDate = readString(formData, "startDate") || null;
    const endDate = readString(formData, "endDate") || null;
    const budgetInput = readString(formData, "budget");

    if (!name) return { ok: false, state: formError("errors.tripName", { name: "errors.tripName" }) };
    if (!isValidCurrency(currency)) return { ok: false, state: formError("errors.currency", { currency: "errors.currency" }) };
    if ((startDate && !isIsoDate(startDate)) || (endDate && !isIsoDate(endDate))) return { ok: false, state: formError("errors.date") };
    if (startDate && endDate && startDate > endDate) return { ok: false, state: formError("errors.dates", { endDate: "errors.dates" }) };

    const budget = budgetInput ? parseAmount(budgetInput, currency) : null;

    if (budgetInput && budget === null) return { ok: false, state: formError("errors.budget", { budget: "errors.budget" }) };

    return {
        ok: true,
        fields: {
            name,
            emoji: (TRIP_EMOJI as readonly string[]).includes(emoji) ? emoji : TRIP_EMOJI[0],
            cover: isCoverTheme(cover) ? cover : "sunset",
            currency,
            startDate,
            endDate,
            budget,
        },
    };
}

/**
 * Persists "who am I" for a trip on this device.
 * @param tripId - Trip scope.
 * @param memberId - Member to act as.
 */
async function writeViewerCookie(tripId: string, memberId: string): Promise<void> {
    (await cookies()).set(COOKIE.viewerPrefix + tripId, memberId, { maxAge: COOKIE_MAX_AGE, sameSite: "lax", path: "/", httpOnly: true });
}

/**
 * Invalidates every page that renders trip data.
 * @param tripId - Trip that changed.
 */
function revalidateTrip(tripId: string): void {
    revalidatePath("/");
    revalidatePath(`/trips/${tripId}`, "layout");
}

/**
 * Creates a trip with its members. The first member is the creator and becomes the viewer.
 * @param _previous - Previous form state (unused).
 * @param formData - Submitted form data.
 * @returns An error state; on success it redirects.
 */
export async function createTrip(_previous: FormState, formData: FormData): Promise<FormState> {
    const parsed = parseTripFields(formData);

    if (!parsed.ok) return parsed.state;

    const names = readStrings(formData, "member").map(function clamp(name) {
        return name.replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH);
    });

    if (!names.length) return formError("errors.members", { member: "errors.members" });
    if (new Set(names.map(nameKey)).size !== names.length) return formError("errors.duplicateMember", { member: "errors.duplicateMember" });

    const tripId = createId();
    const memberRows = names.map(function toRow(name, index) {
        return { id: createId(), tripId, name, tone: index % AVATAR_TONES, position: index };
    });
    const db = getDb();

    await db.batch([db.insert(trips).values({ id: tripId, ...parsed.fields }), db.insert(members).values(memberRows)]);
    await writeViewerCookie(tripId, memberRows[0].id);

    revalidatePath("/");
    redirect(`/trips/${tripId}`);
}

/**
 * Updates trip details. Currency is immutable once expenses exist, because stored minor
 * units are only meaningful in the original currency's exponent.
 *
 * @param tripId - Trip to update (bound).
 * @param _previous - Previous form state (unused).
 * @param formData - Submitted form data.
 * @returns The resulting form state.
 */
export async function updateTrip(tripId: string, _previous: FormState, formData: FormData): Promise<FormState> {
    const parsed = parseTripFields(formData);

    if (!parsed.ok) return parsed.state;

    const db = getDb();
    const [existing] = await db.select({ currency: trips.currency }).from(trips).where(eq(trips.id, tripId)).limit(1);

    if (!existing) return formError("errors.notFound");

    if (existing.currency !== parsed.fields.currency) {
        const [{ value }] = await db.select({ value: count() }).from(expenses).where(eq(expenses.tripId, tripId));

        if (value > 0) return formError("errors.currencyLocked", { currency: "errors.currencyLocked" });
    }

    await db.update(trips).set(parsed.fields).where(eq(trips.id, tripId));
    revalidateTrip(tripId);

    return formSuccess();
}

/**
 * Deletes a trip and everything under it, then returns to the trip list.
 * @param tripId - Trip to delete (bound).
 */
export async function deleteTrip(tripId: string): Promise<void> {
    const db = getDb();
    const tripExpenses = db.select({ id: expenses.id }).from(expenses).where(eq(expenses.tripId, tripId));

    // Explicit order: restrict-FKs on members require dependants to go first.
    await db.batch([
        db.delete(expenseShares).where(inArray(expenseShares.expenseId, tripExpenses)),
        db.delete(expenses).where(eq(expenses.tripId, tripId)),
        db.delete(settlements).where(eq(settlements.tripId, tripId)),
        db.delete(members).where(eq(members.tripId, tripId)),
        db.delete(trips).where(eq(trips.id, tripId)),
    ]);

    (await cookies()).delete(COOKIE.viewerPrefix + tripId);
    revalidatePath("/");
    redirect("/");
}

/**
 * Adds a member to a trip.
 * @param tripId - Trip (bound).
 * @param _previous - Previous form state (unused).
 * @param formData - Submitted form data (`name`).
 * @returns The resulting form state.
 */
export async function addMember(tripId: string, _previous: FormState, formData: FormData): Promise<FormState> {
    const name = readString(formData, "name").replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH);

    if (!name) return formError("errors.title", { name: "errors.title" });

    const db = getDb();
    const existing = await db.select({ name: members.name, position: members.position, tone: members.tone }).from(members).where(eq(members.tripId, tripId));

    const isDuplicate = existing.some(function sameName(member) {
        return nameKey(member.name) === nameKey(name);
    });

    if (isDuplicate) return formError("errors.duplicateMember", { name: "errors.duplicateMember" });

    const nextPosition = existing.reduce(function maxPosition(max, member) {
        return Math.max(max, member.position + 1);
    }, 0);

    await db.insert(members).values({ id: createId(), tripId, name, tone: nextPosition % AVATAR_TONES, position: nextPosition });
    revalidateTrip(tripId);

    return formSuccess();
}

/**
 * Removes a member that has no expenses, shares or settlements.
 * @param tripId - Trip (bound).
 * @param memberId - Member to remove (bound).
 * @param _previous - Previous form state (unused).
 * @returns The resulting form state.
 */
export async function removeMember(tripId: string, memberId: string, _previous: FormState): Promise<FormState> {
    const db = getDb();
    const [[paid], [shared], [settled], [total]] = await Promise.all([
        db.select({ value: count() }).from(expenses).where(eq(expenses.paidById, memberId)),
        db.select({ value: count() }).from(expenseShares).where(eq(expenseShares.memberId, memberId)),
        db
            .select({ value: count() })
            .from(settlements)
            .where(or(eq(settlements.fromMemberId, memberId), eq(settlements.toMemberId, memberId))),
        db.select({ value: count() }).from(members).where(eq(members.tripId, tripId)),
    ]);

    if (paid.value + shared.value + settled.value > 0) return formError("errors.memberInUse");
    if (total.value <= 1) return formError("errors.lastMember");

    await db.delete(members).where(and(eq(members.id, memberId), eq(members.tripId, tripId)));
    revalidateTrip(tripId);

    return formSuccess();
}

/**
 * Sets which member this device acts as.
 * @param tripId - Trip (bound).
 * @param formData - Submitted form data (`memberId`).
 */
export async function setViewer(tripId: string, formData: FormData): Promise<void> {
    const memberId = readString(formData, "memberId");
    const [member] = await getDb()
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.id, memberId), eq(members.tripId, tripId)))
        .limit(1);

    if (member) await writeViewerCookie(tripId, member.id);

    revalidatePath(`/trips/${tripId}`, "layout");
}
