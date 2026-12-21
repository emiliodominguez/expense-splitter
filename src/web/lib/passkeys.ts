import type { AccountDto } from "#contracts/accounts";
import type { OutputOf } from "#contracts/api";
import type { PasskeyDto } from "#contracts/passkeys";

import { call, type Outcome } from "./api";
import { fromBase64Url, toBase64Url } from "./base64url";

/**
 * How a ceremony ended: as a call to the server does, or with the person (or their device) not going through with it.
 */
export type PasskeyEnd<Value> = Outcome<Value> | { readonly kind: "cancelled" };

// How long the browser waits for the person before giving up.
const ceremonyTimeoutMs = 120_000;

/**
 * Whether this browser can make and use passkeys.
 *
 * @returns Whether it can.
 */
export function canUsePasskeys(): boolean {
	return "PublicKeyCredential" in globalThis && "credentials" in navigator;
}

/**
 * What to ask the browser for to make a passkey: one the device can offer by itself at sign-in, behind a fingerprint, a
 * face or a screen lock, and never a second one on an authenticator that already holds one for the account.
 *
 * @param started - What the server answered when the ceremony started.
 * @param appName - The app's name, as the device shows it next to the passkey.
 * @returns The options.
 */
export function creationOptions(started: OutputOf<"passkeys/begin-add">, appName: string): PublicKeyCredentialCreationOptions {
	return {
		challenge: fromBase64Url(started.challenge),
		rp: { id: started.site, name: appName },
		user: { id: fromBase64Url(started.user.id), name: started.user.name, displayName: started.user.displayName },
		pubKeyCredParams: started.algorithms.map(function toParam(alg) {
			return { type: "public-key", alg };
		}),
		excludeCredentials: started.held.map(function toDescriptor(id) {
			return { type: "public-key", id: fromBase64Url(id) };
		}),
		authenticatorSelection: { residentKey: "required", userVerification: "required" },
		attestation: "none",
		timeout: ceremonyTimeoutMs,
	};
}

/**
 * What to ask the browser for to sign in: any passkey the device holds for the site, with its holder verified.
 *
 * @param started - What the server answered when the ceremony started.
 * @returns The options.
 */
export function requestOptions(started: OutputOf<"passkeys/begin-sign-in">): PublicKeyCredentialRequestOptions {
	return { challenge: fromBase64Url(started.challenge), rpId: started.site, userVerification: "required", timeout: ceremonyTimeoutMs };
}

/**
 * Run a ceremony in the browser.
 *
 * @param run - Asks the browser.
 * @returns What the browser produced, or undefined when the person closed it, the device refused or time ran out.
 */
async function ceremony(run: () => Promise<Credential | null>): Promise<PublicKeyCredential | undefined> {
	try {
		const credential = await run();

		return credential instanceof PublicKeyCredential ? credential : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Add a passkey to the signed-in account: the server checks the password and starts the ceremony, the browser makes the
 * passkey, and the server keeps its public half.
 *
 * @param password - The account's password.
 * @param name - What the person calls the passkey.
 * @param appName - The app's name.
 * @returns The account's passkeys afterwards, or how it fell short.
 */
export async function addPasskey(password: string, name: string, appName: string): Promise<PasskeyEnd<readonly PasskeyDto[]>> {
	const started = await call("passkeys/begin-add", { password });

	if (started.kind !== "ok") {
		return started;
	}

	const credential = await ceremony(function create() {
		return navigator.credentials.create({ publicKey: creationOptions(started.value, appName) });
	});

	const response = credential?.response;
	const publicKey = response instanceof AuthenticatorAttestationResponse ? response.getPublicKey() : null;

	if (!(response instanceof AuthenticatorAttestationResponse) || publicKey === null) {
		return { kind: "cancelled" };
	}

	const added = await call("passkeys/add", {
		name,
		clientData: toBase64Url(response.clientDataJSON),
		authenticatorData: toBase64Url(response.getAuthenticatorData()),
		publicKey: toBase64Url(publicKey),
		algorithm: response.getPublicKeyAlgorithm(),
	});

	return added.kind === "ok" ? { kind: "ok", value: added.value.passkeys } : added;
}

/**
 * Sign in with whichever passkey the device offers.
 *
 * @returns The account signed in to, or how it fell short.
 */
export async function signInWithPasskey(): Promise<PasskeyEnd<AccountDto>> {
	const started = await call("passkeys/begin-sign-in", {});

	if (started.kind !== "ok") {
		return started;
	}

	const credential = await ceremony(function get() {
		return navigator.credentials.get({ publicKey: requestOptions(started.value) });
	});

	const response = credential?.response;

	if (!credential || !(response instanceof AuthenticatorAssertionResponse)) {
		return { kind: "cancelled" };
	}

	return call("passkeys/sign-in", {
		id: toBase64Url(credential.rawId),
		clientData: toBase64Url(response.clientDataJSON),
		authenticatorData: toBase64Url(response.authenticatorData),
		signature: toBase64Url(response.signature),
	});
}
