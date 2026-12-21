import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parse } from "postcss-scss";
import valueParser from "postcss-value-parser";
import stylelint from "stylelint";

const tokenDirectory = resolve(fileURLToPath(new URL("../src/web/styles/tokens/", import.meta.url)));
const breakpointFile = fileURLToPath(new URL("../src/web/styles/_breakpoints.scss", import.meta.url));
const ruleName = "workspace/design-tokens";
const colorFunctions = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)$/iu;
const structuralNumbers = /^(?:grid(?:-.+)?|flex(?:-.+)?|order|aspect-ratio|column-count)$/u;
const structuralPercentages = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|grid(?:-.+)?)$/u;
const tokenOnlyKeywords = /^(?:font(?:-family|-size|-weight)?|line-height|letter-spacing|(?:transition|animation)-timing-function)$/u;
const inheritedKeywords = new Set(["inherit", "initial", "unset", "revert", "revert-layer", "normal"]);

// Dashed idents in these properties name anchors and timelines; they are not custom property references.
const namingProperties =
	/^(?:anchor-name|anchor-scope|position-anchor|view-transition-name|timeline-scope|(?:scroll|view)-timeline-name|animation-timeline)$/u;

const messages = stylelint.utils.ruleMessages(ruleName, {
	expected:
		"Use a shared CSS design token; define literals only in src/web/styles/tokens and query thresholds in src/web/styles/_breakpoints.scss.",
	unknown: function unknown(name) {
		return `Unknown design token ${String(name)}; declare it in src/web/styles/tokens before use.`;
	},
	query: "CSS custom properties cannot resolve size query conditions; use the shared Sass breakpoint exports.",
	global: "Only src/web/styles/global.scss loads tokens and reset; modules use the non-emitting styles/_api.scss.",
});

/**
 * Read the canonical token names on each lint run so watch mode sees new definitions.
 *
 * @param root - Current document, including unsaved editor changes.
 * @param filename - Current document path.
 * @returns Shared tokens and aliases declared in the current document.
 */
function tokenNames(root, filename) {
	const names = new Set();

	for (const file of readdirSync(tokenDirectory)) {
		if (!file.endsWith(".scss") || join(tokenDirectory, file) === filename) {
			continue;
		}

		parse(readFileSync(join(tokenDirectory, file), "utf8")).walkDecls(function collect(declaration) {
			if (declaration.prop.startsWith("--")) {
				names.add(declaration.prop);
			}
		});
	}

	root.walkDecls(function collect(declaration) {
		if (declaration.prop.startsWith("--")) {
			names.add(declaration.prop);
		}
	});

	return names;
}

/**
 * Distinguish structural CSS numbers from visual decisions that require tokens.
 *
 * @param word - Parsed value word.
 * @param property - Owning declaration or query.
 * @returns Whether the numeric value is structural.
 */
function structuralNumber(word, property) {
	const dimension = valueParser.unit(word);

	if (!dimension) {
		return false;
	}

	if (dimension.number === "0" && dimension.unit === "") {
		return true;
	}

	if (dimension.unit === "%" && dimension.number === "100" && structuralPercentages.test(property)) {
		return true;
	}

	if (dimension.unit === "fr" && dimension.number === "1" && property.startsWith("grid")) {
		return true;
	}

	return dimension.unit === "" && /^-?\d+$/u.test(dimension.number) && structuralNumbers.test(property);
}

/**
 * Enforce runtime design tokens in declarations and shared compile-time query thresholds.
 *
 * @param enabled - Whether to enforce the policy.
 * @returns A PostCSS root visitor.
 */
function designTokens(enabled) {
	return async function checkRoot(root, result) {
		if (!enabled) {
			return;
		}

		const filename = resolve(root.source?.input.file ?? "");
		const definitions = dirname(filename) === tokenDirectory;
		const names = tokenNames(root, filename);
		const argumentColors = parse("");
		const argumentSources = new Map();

		/**
		 * Inspect nested values, including fallbacks, without inspecting URLs or content strings.
		 *
		 * @param value - CSS declaration value or at-rule parameters.
		 * @param property - Declaration property or query kind.
		 * @param node - Source node for the diagnostic.
		 * @param literals - Whether this declaration owns canonical values.
		 */
		function checkValue(value, property, node, literals = false) {
			valueParser(value).walk(function checkPart(part) {
				if (part.type === "function" && part.value.toLowerCase() === "style" && property === "container") {
					checkValue(valueParser.stringify(part.nodes), "style-query", node);

					return false;
				}

				if (part.type === "function" && part.value.toLowerCase() === "var" && ["media", "container"].includes(property)) {
					stylelint.utils.report({ ruleName, result, node, message: messages.query });

					return false;
				}

				if (part.type === "function" && part.value.toLowerCase() === "url") {
					return false;
				}

				if (part.type === "word" && part.value.startsWith("--")) {
					if (!names.has(part.value) && !namingProperties.test(property)) {
						stylelint.utils.report({ ruleName, result, node, message: messages.unknown(part.value) });
					}

					return true;
				}

				if (literals || part.type === "space" || part.type === "comment" || part.type === "div") {
					return true;
				}

				const numeric = part.type === "word" && valueParser.unit(part.value);
				const literalColor = (part.type === "function" && colorFunctions.test(part.value)) || /^#(?!\{)/u.test(part.value);
				const sassValue = part.type === "word" && part.value.includes("$") && !["media", "container", "mixin", "function"].includes(property);

				const visualKeyword =
					part.type === "word" &&
					((/^(?:border|outline)/u.test(property) && /^(?:thin|medium|thick)$/u.test(part.value)) ||
						(/^(?:transition|animation)/u.test(property) &&
							/^(?:ease(?:-in|-out|-in-out)?|linear|step-start|step-end)$/u.test(part.value)));

				const typeKeyword =
					["word", "string"].includes(part.type) && tokenOnlyKeywords.test(property) && !inheritedKeywords.has(part.value) && !numeric;

				if ((numeric && !structuralNumber(part.value, property)) || literalColor || sassValue || typeKeyword || visualKeyword) {
					stylelint.utils.report({ ruleName, result, node, message: messages.expected });

					return false;
				}

				return true;
			});
		}

		root.walkDecls(function checkDeclaration(declaration) {
			if (declaration.prop.startsWith("$") && filename === breakpointFile) {
				return;
			}

			checkValue(declaration.value, declaration.prop, declaration, definitions && declaration.prop.startsWith("--"));
		});

		root.walkAtRules(/^(?:media|container|include|mixin|function|return)$/u, function checkParameters(atRule) {
			checkValue(atRule.params, atRule.name, atRule);

			if (["include", "mixin", "function", "return"].includes(atRule.name)) {
				const argumentsStart = atRule.params.indexOf("(");
				const value = atRule.name === "return" ? atRule.params : argumentsStart === -1 ? "" : atRule.params.slice(argumentsStart + 1, -1);

				argumentColors.append({ prop: "color", value, source: atRule.source });
				argumentSources.set(argumentColors.last, atRule);
			}
		});

		root.walkAtRules(/^(?:use|forward)$/u, function checkImport(atRule) {
			const source = valueParser(atRule.params).nodes[0]?.value;

			if (
				source &&
				!filename.replaceAll("\\", "/").endsWith("/styles/global.scss") &&
				/(?:^|\/)(?:tokens(?:\/.*)?|_?reset(?:\.scss)?)$/u.test(source)
			) {
				stylelint.utils.report({ ruleName, result, node: atRule, message: messages.global });
			}
		});

		await stylelint.utils.checkAgainstRule(
			{ ruleName: "color-named", ruleSettings: "never", root: argumentColors },
			function reportColor(warning) {
				stylelint.utils.report({ ruleName, result, node: argumentSources.get(warning.node), message: messages.expected });
			},
		);
	};
}

designTokens.ruleName = ruleName;
designTokens.messages = messages;
export default stylelint.createPlugin(ruleName, designTokens);
