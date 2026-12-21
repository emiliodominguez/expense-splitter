import type { ReactNode } from "react";

import { Button } from "./components/button";
import { useTranslation } from "./lib/i18n";
import { OutboxProvider } from "./lib/outbox-provider";
import { Link, useRoute } from "./lib/router";
import { useSession } from "./lib/session";
import { AccountScreen } from "./screens/account";
import { AuthScreen } from "./screens/auth";
import { GroupScreen } from "./screens/group";
import { GroupsScreen } from "./screens/groups";
import { JoinScreen } from "./screens/join";
import { ResetScreen } from "./screens/reset";
import { Message, Shell } from "./screens/shell";

/**
 * The app: who is signed in decides whether the person sees the way in or their groups, and the address decides which
 * screen.
 *
 * @returns The current screen.
 */
export function App(): ReactNode {
	const { t } = useTranslation();
	const session = useSession();
	const route = useRoute();

	switch (session.state.kind) {
		case "loading": {
			return <Message title={t("app.name")} body={t("status.checking")} />;
		}

		case "unreachable": {
			return (
				<Message title={t("app.name")} body={t("status.offline")}>
					<Button kind="primary" icon="refresh" onPress={session.retry}>
						{t("actions.retry")}
					</Button>
				</Message>
			);
		}

		case "signed-out": {
			return route.kind === "reset" ? <ResetScreen /> : <AuthScreen invited={route.kind === "join"} />;
		}

		case "signed-in": {
			const { account } = session.state;

			// A mailed link works on a device that is signed in too, perhaps to another account.
			if (route.kind === "reset") {
				return <ResetScreen />;
			}

			return (
				<OutboxProvider key={account.id} account={account}>
					<Shell account={account}>
						{route.kind === "home" ? <GroupsScreen account={account} /> : undefined}
						{route.kind === "group" ? <GroupScreen key={route.groupId} accountId={account.id} groupId={route.groupId} /> : undefined}
						{route.kind === "join" ? <JoinScreen key={route.token} token={route.token} account={account} /> : undefined}
						{route.kind === "account" ? <AccountScreen account={account} /> : undefined}
						{route.kind === "not-found" ? (
							<Message title={t("not-found.title")} body={t("not-found.body")}>
								<Link to="/">{t("not-found.home")}</Link>
							</Message>
						) : undefined}
					</Shell>
				</OutboxProvider>
			);
		}

		default: {
			return session.state satisfies never;
		}
	}
}
