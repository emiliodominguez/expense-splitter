import type { MessageKey } from "@/lib/i18n/dictionaries";

/**
 * Result of a form action, consumed by `useActionState`. Errors are message keys so the
 * client renders them in the active locale.
 */
export type FormState =
    | { status: "idle" }
    | { status: "success"; at: number }
    | { status: "error"; error: MessageKey; fields?: Partial<Record<string, MessageKey>> };

/**
 * Initial state for `useActionState`.
 */
export const IDLE: FormState = { status: "idle" };

/**
 * Builds an error state.
 * @param error - Form-level message.
 * @param fields - Optional per-field messages.
 * @returns The error state.
 */
export function formError(error: MessageKey, fields?: Partial<Record<string, MessageKey>>): FormState {
    return { status: "error", error, fields };
}

/**
 * Builds a success state. `at` makes consecutive successes distinct for effects.
 * @returns The success state.
 */
export function formSuccess(): FormState {
    return { status: "success", at: Date.now() };
}

/**
 * Reads a trimmed string field.
 * @param formData - Submitted form data.
 * @param name - Field name.
 * @returns The trimmed value, or `""` when missing.
 */
export function readString(formData: FormData, name: string): string {
    const value = formData.get(name);

    return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads every value of a repeated field, trimmed, dropping empties.
 * @param formData - Submitted form data.
 * @param name - Field name.
 * @returns Non-empty values in submission order.
 */
export function readStrings(formData: FormData, name: string): string[] {
    return formData
        .getAll(name)
        .map(function trim(value) {
            return typeof value === "string" ? value.trim() : "";
        })
        .filter(Boolean);
}

/**
 * Validates an ISO calendar date (`YYYY-MM-DD`) including day-of-month bounds.
 * @param value - Candidate value.
 * @returns `true` when it is a real calendar date.
 */
export function isIsoDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const date = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Normalises a member name for uniqueness checks.
 * @param name - Display name.
 * @returns Case-folded, whitespace-collapsed key.
 */
export function nameKey(name: string): string {
    return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}
