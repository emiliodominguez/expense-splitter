import stylelint from "stylelint";

const ruleName = "workspace/reusable-sassdoc";

const messages = stylelint.utils.ruleMessages(ruleName, {
	expected: "Document reusable Sass declarations with a concise /// SassDoc comment.",
});

/**
 * Check documentation on reusable declarations, never ordinary class rules.
 *
 * @param enabled - Whether to enforce the policy.
 * @returns A PostCSS root visitor.
 */
function reusableSassdoc(enabled) {
	return function checkRoot(root, result) {
		if (!enabled) {
			return;
		}

		root.walk(function checkNode(node) {
			const reusable =
				(node.type === "atrule" && ["mixin", "function"].includes(node.name)) || (node.type === "rule" && node.selector.startsWith("%"));

			if (!reusable) {
				return;
			}

			const previous = node.prev();

			if (previous?.type === "comment" && previous.raws.inline && previous.text.startsWith("/") && previous.text.slice(1).trim()) {
				return;
			}

			stylelint.utils.report({ ruleName, result, node, message: messages.expected });
		});
	};
}

reusableSassdoc.ruleName = ruleName;
reusableSassdoc.messages = messages;
export default stylelint.createPlugin(ruleName, reusableSassdoc);
