/**
 * Where the API lives, before a procedure's name.
 */
export const apiPrefix = "/api/";

/**
 * Where a group's live stream lives, before the group's identifier. `GET` it for server-sent events: the stream says
 * when the group changed, never what changed, and the listener asks for the group again.
 */
export const liveGroupPrefix = "/api/live/groups/";

/**
 * Where the pictures accounts wear live, before a picture's key. `GET` one with a signed-in device.
 */
export const avatarPrefix = "/api/avatars/";

/**
 * The events of a live stream: it is connected, the group changed, or the group is no longer the listener's to watch.
 */
export const liveEvents = { ready: "ready", changed: "changed", gone: "gone" } as const;

export type LiveEvent = (typeof liveEvents)[keyof typeof liveEvents];

/**
 * Where the service worker that keeps the app for use without signal is served. It sits at the root so it controls
 * every address of the app.
 */
export const workerAddress = "/sw.js";

/**
 * The screen where a person asks for a new password, and where a mailed link leads. The link carries its secret after
 * a `#`.
 */
export const resetPath = "/reset";
