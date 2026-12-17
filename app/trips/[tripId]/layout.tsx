import type { Metadata } from "next";
import type { ReactNode } from "react";
import { TripShell } from "@/components/shell/TripShell";
import { listTrips } from "@/lib/data/queries";
import { getTripContext } from "@/lib/data/trip-context";

/**
 * Route params for trip pages.
 */
interface TripLayoutProps {
    params: Promise<{ tripId: string }>;
    children: ReactNode;
}

/**
 * Uses the trip name as the title template base.
 * @param props - Layout props.
 * @returns Metadata.
 */
export async function generateMetadata(props: Pick<TripLayoutProps, "params">): Promise<Metadata> {
    const { tripId } = await props.params;
    const context = await getTripContext(tripId);

    return { title: { default: context.trip.name, template: `%s · ${context.trip.name}` } };
}

/**
 * Wraps every trip page in the responsive shell.
 * @param props - Layout props.
 * @returns The shell.
 */
export default async function TripLayout(props: TripLayoutProps): Promise<ReactNode> {
    const { tripId } = await props.params;
    const [context, trips] = await Promise.all([getTripContext(tripId), listTrips()]);

    return (
        <TripShell trip={context.trip} viewer={context.viewer} trips={trips}>
            {props.children}
        </TripShell>
    );
}
