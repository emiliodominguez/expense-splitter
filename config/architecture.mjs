import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const subpathImports = {
	"#core/": "src/core/",
	"#platform/": "src/platform/",
	"#contracts/": "src/contracts/",
	"#locales/": "src/locales/",
};

const layers = new Set(["domain", "application", "infrastructure"]);

/**
 * Describe where a repository file sits in the architecture.
 *
 * @param path - Repository-relative POSIX path.
 * @returns The owning area plus bounded context and layer when the file belongs to the core.
 */
export function locate(path) {
	const parts = path.split("/");

	if (parts[0] !== "src") {
		return { area: "outside" };
	}

	if (parts[1] === "core") {
		const context = parts[2] ?? "";
		const layer = layers.has(parts[3] ?? "") ? parts[3] : "public";

		return { area: "core", context, layer };
	}

	return { area: parts[1] ?? "outside" };
}

/**
 * Turn an import specifier into a repository path, a builtin or an external package.
 *
 * @param fromFile - Absolute path of the importing file.
 * @param specifier - Import source exactly as written.
 * @returns The classified import target.
 */
export function classify(fromFile, specifier) {
	if (specifier.startsWith("node:")) {
		return { kind: "builtin", name: specifier };
	}

	for (const [prefix, target] of Object.entries(subpathImports)) {
		if (specifier.startsWith(prefix)) {
			return { kind: "internal", path: target + specifier.slice(prefix.length) };
		}
	}

	if (specifier.startsWith(".")) {
		const absolute = resolve(dirname(fromFile), specifier);

		return { kind: "internal", path: relative(root, absolute).split(sep).join("/") };
	}

	return { kind: "external", name: specifier };
}

/**
 * Decide whether a core file may depend on another core file.
 *
 * @param from - Importing core location.
 * @param to - Imported core location.
 * @returns A violation message, or undefined when the dependency follows the layer rules.
 */
function coreToCore(from, to) {
	const sameContext = from.context === to.context;
	const shared = to.context === "shared";

	if (from.layer === "domain") {
		return (sameContext || shared) && to.layer === "domain"
			? undefined
			: "Domain code depends only on its own context's domain and the shared kernel.";
	}

	if (from.layer === "application") {
		return (sameContext || shared) && to.layer !== "infrastructure"
			? undefined
			: "Application code depends on its own domain, its own ports and the shared kernel; reach other contexts through ports.";
	}

	if (from.layer === "infrastructure") {
		if (sameContext || shared) {
			return undefined;
		}

		return to.layer === "application" || to.layer === "public"
			? undefined
			: "Infrastructure adapts another context only through its application services or public entry point.";
	}

	return sameContext || shared || to.layer === "application" || to.layer === "public"
		? undefined
		: "A context's public entry point re-exports its own layers only.";
}

/**
 * Check one import against the architecture policy.
 *
 * @param fromFile - Absolute path of the importing file.
 * @param specifier - Import source exactly as written.
 * @returns A violation message, or undefined when the import is allowed.
 */
export function violation(fromFile, specifier) {
	const from = locate(relative(root, fromFile).split(sep).join("/"));
	const target = classify(fromFile, specifier);

	if (/\.test\.tsx?$/u.test(fromFile) && target.kind === "external" && target.name === "vitest") {
		return undefined;
	}

	const to = target.kind === "internal" ? locate(target.path) : undefined;

	switch (from.area) {
		case "core": {
			if (from.layer === "domain" || from.layer === "application") {
				if (target.kind !== "internal") {
					return "Domain and application layers stay framework-free: no packages or builtins.";
				}

				return to?.area === "core" ? coreToCore(from, to) : "Domain and application layers depend only on the core.";
			}

			if (to && !["core", "platform"].includes(to.area)) {
				return "Core infrastructure depends only on the core and the platform.";
			}

			return to?.area === "core" ? coreToCore(from, to) : undefined;
		}

		case "platform": {
			return to && !(to.area === "platform" || (to.area === "core" && to.context === "shared"))
				? "The platform depends only on itself and the shared kernel."
				: undefined;
		}

		case "contracts": {
			if (target.kind === "external" && target.name === "zod") {
				return undefined;
			}

			return to?.area === "contracts" ? undefined : "Contracts are pure schemas: only zod and other contracts.";
		}

		case "web": {
			if (target.kind === "builtin") {
				return "The web app runs in a browser: no Node builtins; call the server through the contracts.";
			}

			return to && !["web", "contracts", "locales"].includes(to.area)
				? "The web app reaches the system only through contracts and translates with locales."
				: undefined;
		}

		case "locales": {
			return target.kind === "internal" && to?.area === "locales"
				? undefined
				: "Locale catalogs are pure data: they import only other catalogs.";
		}

		case "server": {
			return to?.area === "web" ? "The server must not import web app code; it only serves the built files." : undefined;
		}

		default: {
			return undefined;
		}
	}
}
