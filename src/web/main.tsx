import "./styles/global.scss";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { workerAddress } from "#contracts/paths";

import { App } from "./app";
import { watchDeviceApp } from "./lib/device-app";
import { TranslationProvider } from "./lib/i18n";
import { SessionProvider } from "./lib/session";

// The worker keeps the app for use without signal. It is only for the built app: in development it would serve stale
// files. Where a browser will not take one, the app works as before, only not without signal.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
	void navigator.serviceWorker.register(workerAddress).catch(function carryOn() {
		return undefined;
	});
}

watchDeviceApp();

const root = document.querySelector("#root");

if (!root) {
	throw new Error("The page has no #root element.");
}

createRoot(root).render(
	<StrictMode>
		<TranslationProvider>
			<SessionProvider>
				<App />
			</SessionProvider>
		</TranslationProvider>
	</StrictMode>,
);
