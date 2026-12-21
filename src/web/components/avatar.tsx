import { type ReactNode, useState } from "react";

import { avatarAddress, initialsOf } from "../lib/avatar";

import styles from "./avatar.module.scss";

/**
 * The picture a person wears, or their initials when they wear none or it cannot be fetched. It says nothing to a screen
 * reader: the name beside it does.
 *
 * @param props - Component props.
 * @param props.name - What the person is called.
 * @param props.avatar - The key of their picture, when they chose one.
 * @param props.size - How large to draw it.
 * @returns The picture.
 */
export function Avatar({
	name,
	avatar,
	size = "small",
}: {
	readonly name: string;
	readonly avatar: string | null;
	readonly size?: "small" | "large";
}): ReactNode {
	// The key whose picture did not arrive: a new picture gets a new key, and with it another try.
	const [missing, setMissing] = useState<string>();

	return (
		<span className={`${styles["avatar"]} ${styles[size]}`} aria-hidden="true">
			{avatar === null || avatar === missing ? (
				initialsOf(name)
			) : (
				<img
					className={styles["picture"]}
					src={avatarAddress(avatar)}
					alt=""
					decoding="async"
					onError={function fallBack() {
						setMissing(avatar);
					}}
				/>
			)}
		</span>
	);
}
