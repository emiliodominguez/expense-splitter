import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { summarizeTrip, type TripBundle, type TripMember, type TripSummary } from "@/lib/domain/summary";
import { getViewerId } from "@/lib/preferences";
import { getTripBundle } from "./queries";

/**
 * Everything a trip page needs, resolved once per request.
 */
export interface TripContext extends TripBundle {
    /** Derived figures. */
    summary: TripSummary;
    /** Member this device acts as, if chosen and still present. */
    viewer: TripMember | null;
    /** Member lookup. */
    memberById: Map<string, TripMember>;
}

/**
 * Loads the trip, its summary and the viewer, or renders the 404 page.
 * @param tripId - Trip id from the route.
 * @returns The trip context.
 */
export const getTripContext = cache(async function getTripContext(tripId: string): Promise<TripContext> {
    const [bundle, viewerId] = await Promise.all([getTripBundle(tripId), getViewerId(tripId)]);

    if (!bundle) notFound();

    const memberById = new Map(
        bundle.members.map(function entry(member) {
            return [member.id, member] as const;
        }),
    );

    return {
        ...bundle,
        summary: summarizeTrip(bundle),
        viewer: (viewerId && memberById.get(viewerId)) || null,
        memberById,
    };
});
