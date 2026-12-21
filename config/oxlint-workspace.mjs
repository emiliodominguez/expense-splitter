import { violation } from "./architecture.mjs";

/**
 * Enforce the bounded-context and layer dependency rules on every import and re-export.
 *
 * @param context - Linter rule context.
 * @returns Import, re-export and dynamic import visitors.
 */
function createArchitectureRule(context) {
	/**
	 * Report a source literal that breaks the architecture policy.
	 *
	 * @param source - String literal node holding the specifier.
	 */
	function check(source) {
		if (source?.type !== "Literal" || typeof source.value !== "string") {
			return;
		}

		const message = violation(context.filename, source.value);

		if (message) {
			context.report({ node: source, message });
		}
	}

	return {
		ImportDeclaration(node) {
			check(node.source);
		},
		ExportNamedDeclaration(node) {
			check(node.source);
		},
		ExportAllDeclaration(node) {
			check(node.source);
		},
		ImportExpression(node) {
			check(node.source);
		},
	};
}

/**
 * Require bracket access only for actual SCSS Module imports.
 *
 * @param context - Linter rule context.
 * @returns AST visitors.
 */
function createStyleModuleRule(context) {
	const bindings = new Set();

	return {
		ImportDeclaration(node) {
			if (String(node.source.value).endsWith(".module.scss")) {
				for (const specifier of node.specifiers) {
					bindings.add(specifier.local.name);
				}
			}
		},
		MemberExpression(node) {
			if (node.object.type === "Identifier" && bindings.has(node.object.name) && !node.computed) {
				context.report({ node, messageId: "brackets" });
			}
		},
	};
}

/**
 * Keep presentation inside linted SCSS Modules; only the web entry loads global styles.
 *
 * @param context - Linter rule context.
 * @returns Stylesheet import and JSX visitors.
 */
function createStyleBoundaryRule(context) {
	const filename = context.filename.replaceAll("\\", "/");
	// The page entry loads the global stylesheet once, and it declares the fonts; everything else imports SCSS Modules.
	const entries = { "/src/web/main.tsx": "./styles/global.scss" };
	const entry = Object.entries(entries).find(([path]) => filename.endsWith(path));

	if (!filename.includes("/src/web/")) {
		return {};
	}

	return {
		ImportDeclaration(node) {
			const source = node.source.value;
			// A font package's own stylesheet declares every subset it ships; the fonts come only from styles/fonts.css.
			const stylesheet = /\.(?:css|scss|sass)(?:[?#].*)?$/u.test(source) || source.startsWith("@fontsource");
			const module = source.endsWith(".module.scss");
			const globalEntry = entry !== undefined && source === entry[1];

			if (stylesheet && !module && !globalEntry) {
				context.report({ node: node.source, messageId: "stylesheet" });
			}
		},
		JSXAttribute(node) {
			if (node.name.type === "JSXIdentifier" && node.name.name === "style") {
				context.report({ node, messageId: "inline" });
			}
		},
	};
}

const letter = /\p{L}/u;
const code = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/u;

const textAttributes = new Set([
	"aria-label",
	"aria-description",
	"aria-placeholder",
	"aria-roledescription",
	"title",
	"placeholder",
	"alt",
	"label",
]);

const textProperties = new Set(["label", "sublabel", "title", "message", "detail", "buttonLabel", "toolTip", "placeholder"]);
const telemetryMethods = new Set(["info", "warn", "error"]);
const builtinErrors = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "AggregateError"]);

/**
 * Whether a node is a string literal or a template whose static text a person would read.
 *
 * @param node - Expression node.
 * @returns True when it contains human-language letters.
 */
function isHumanText(node) {
	if (node?.type === "ConditionalExpression") {
		return isHumanText(node.consequent) || isHumanText(node.alternate);
	}

	if (node?.type === "LogicalExpression") {
		return isHumanText(node.left) || isHumanText(node.right);
	}

	if (node?.type === "Literal" && typeof node.value === "string") {
		return letter.test(node.value);
	}

	if (node?.type === "TemplateLiteral") {
		return node.quasis.some((quasi) => letter.test(quasi.value.cooked ?? ""));
	}

	return false;
}

/**
 * Keep human-readable text out of code: the web app and the server translate catalog keys, the core raises error codes,
 * and telemetry uses dotted English event names that never depend on the reader's language.
 *
 * @param context - Linter rule context.
 * @returns JSX, property and call visitors.
 */
function createHardcodedTextRule(context) {
	const filename = context.filename.replaceAll("\\", "/");
	const web = filename.includes("/src/web/");
	const server = filename.includes("/src/server/");
	const tests = /\.test\.tsx?$/u.test(filename) || filename.includes("/tests/");

	if (tests || filename.includes("/src/locales/")) {
		return {};
	}

	return {
		JSXText(node) {
			if (web && letter.test(node.value)) {
				context.report({ node, messageId: "jsx" });
			}
		},
		JSXExpressionContainer(node) {
			if (web && node.parent?.type !== "JSXAttribute" && isHumanText(node.expression)) {
				context.report({ node, messageId: "jsx" });
			}
		},
		JSXAttribute(node) {
			const name = node.name.type === "JSXIdentifier" ? node.name.name : "";
			const value = node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value;

			if (web && textAttributes.has(name) && isHumanText(value)) {
				context.report({ node, messageId: "attribute", data: { name } });
			}
		},
		Property(node) {
			const key = node.key?.type === "Identifier" ? node.key.name : node.key?.value;

			if ((web || server) && textProperties.has(key) && isHumanText(node.value)) {
				context.report({ node: node.value, messageId: "property", data: { name: String(key) } });
			}
		},
		"NewExpression, CallExpression"(node) {
			const callee = node.callee;
			const name = callee.type === "Identifier" ? callee.name : undefined;
			const method = callee.type === "MemberExpression" && callee.property.type === "Identifier" ? callee.property.name : undefined;
			const receiver = callee.type === "MemberExpression" ? context.sourceCode.getText(callee.object) : "";

			const errorFactory =
				(node.type === "NewExpression" && (name ?? "").endsWith("Error") && !builtinErrors.has(name ?? "")) || name === "ensure";

			const telemetry =
				method !== undefined &&
				((telemetryMethods.has(method) && /telemetry/iu.test(receiver)) || (method === "capture" && /analytics/iu.test(receiver)));

			if (!errorFactory && !telemetry) {
				return;
			}

			const position = name === "ensure" ? 1 : 0;
			const identifier = node.arguments[position];

			if (identifier?.type === "Literal" && typeof identifier.value === "string" && !code.test(identifier.value)) {
				context.report({ node: identifier, messageId: telemetry ? "event" : "code" });
			}

			if (errorFactory) {
				for (const argument of node.arguments.slice(position + 1)) {
					if (isHumanText(argument)) {
						context.report({ node: argument, messageId: "code" });
					}
				}
			}
		},
	};
}

export default {
	meta: { name: "workspace" },
	rules: {
		"no-hardcoded-text": {
			meta: {
				type: "problem",
				schema: [],
				messages: {
					jsx: 'Render text through the translator (t("key")); add the key to every catalog in src/locales.',
					attribute: 'Translate the {{name}} attribute through t("key") instead of writing text in the component.',
					property: "Translate {{name}} through the locale catalog instead of writing text in code.",
					code: "Domain errors carry a dotted code and string params; the presentation layer translates them.",
					event: 'Telemetry and analytics events are dotted English identifiers such as "expense.added", independent of the reader\'s language.',
				},
			},
			create: createHardcodedTextRule,
		},
		architecture: {
			meta: { type: "problem", schema: [] },
			create: createArchitectureRule,
		},
		"style-module-access": {
			meta: { type: "suggestion", schema: [], messages: { brackets: 'Access SCSS Modules with styles["class-name"].' } },
			create: createStyleModuleRule,
		},
		"style-boundaries": {
			meta: {
				type: "problem",
				schema: [],
				messages: {
					stylesheet:
						"Import an SCSS Module. Only the page entry (src/web/main.tsx) loads the global stylesheet, which declares the fonts.",
					inline: "Move presentation into a token-based SCSS Module; inline styles bypass the design policy.",
				},
			},
			create: createStyleBoundaryRule,
		},
	},
};
