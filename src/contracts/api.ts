import type { z } from "zod";

import { accountsProcedures } from "./accounts";
import { groupsProcedures } from "./groups";
import { notificationsProcedures } from "./notifications";
import { passkeysProcedures } from "./passkeys";

/**
 * Every procedure of the API, by name. A procedure is called with `POST /api/<name>` and a JSON body matching its
 * input; it answers its output with status 200, or a failure with the status of its code.
 */
export const procedures = { ...accountsProcedures, ...groupsProcedures, ...notificationsProcedures, ...passkeysProcedures } as const;

export type ProcedureName = keyof typeof procedures;

/**
 * What a procedure takes.
 */
export type InputOf<Name extends ProcedureName> = z.infer<(typeof procedures)[Name]["input"]>;

/**
 * What a procedure answers.
 */
export type OutputOf<Name extends ProcedureName> = z.infer<(typeof procedures)[Name]["output"]>;

/**
 * Whether a procedure needs a signed-in device.
 */
export type AccessOf<Name extends ProcedureName> = (typeof procedures)[Name]["access"];

export { apiPrefix, avatarPrefix, type LiveEvent, liveEvents, liveGroupPrefix } from "./paths";
