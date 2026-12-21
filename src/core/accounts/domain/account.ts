import type { AccountId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";

import type { AvatarKey } from "./avatar";
import type { DisplayName } from "./display-name";
import type { EmailAddress } from "./email-address";
import type { PaymentAlias } from "./payment-alias";

/**
 * Languages the interface speaks. The domain keeps its own list so it depends on no catalog; a policy test keeps it equal
 * to the catalogs'.
 */
export const accountLocales = ["es-AR", "en", "pt-BR"] as const;

export type AccountLocale = (typeof accountLocales)[number];

/**
 * A person who signs in.
 */
export interface Account {
	readonly id: AccountId;
	readonly email: EmailAddress;
	readonly name: DisplayName;
	/**
	 * Language the person reads the interface in.
	 */
	readonly locale: AccountLocale;
	/**
	 * Where the person wants to be paid, when they said so.
	 */
	readonly paymentAlias: Lookup<PaymentAlias>;
	/**
	 * The picture the person wears, when they chose one.
	 */
	readonly avatar: Lookup<AvatarKey>;
	readonly createdAt: Date;
}

/**
 * What a person may change about their own account.
 */
export interface ProfileChange {
	readonly name: DisplayName;
	readonly locale: AccountLocale;
	readonly paymentAlias: Lookup<PaymentAlias>;
}
