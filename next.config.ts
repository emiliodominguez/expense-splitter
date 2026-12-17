import type { NextConfig } from "next";

/**
 * Next.js configuration.
 */
const nextConfig: NextConfig = {
    // Native libSQL bindings must be required at runtime, not bundled.
    serverExternalPackages: ["@libsql/client", "libsql"],
    experimental: {
        // Keeps navigations and Server Actions pending while offline and retries them on reconnect.
        useOffline: true,
    },
    async headers() {
        return [
            {
                source: "/sw.js",
                headers: [
                    { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
                    { key: "Content-Type", value: "application/javascript; charset=utf-8" },
                    { key: "Service-Worker-Allowed", value: "/" },
                ],
            },
        ];
    },
};

export default nextConfig;
