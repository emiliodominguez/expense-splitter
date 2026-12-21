export const importGroups = [["^\\u0000"], ["^node:"], ["^@?\\w"], ["^#"], ["^\\."], ["^.+\\.module\\.scss$"]];

export const jsdocRules = {
	"jsdoc-js/require-jsdoc": ["error", { require: { FunctionDeclaration: true, MethodDefinition: true, ClassDeclaration: true } }],
	"jsdoc-js/require-param": ["error", { checkDestructured: false }],
	"jsdoc-js/require-param-description": "error",
	"jsdoc-js/require-returns": ["error", { checkGetters: false }],
	"jsdoc-js/require-returns-description": "error",
	"jsdoc-js/require-description": "error",
	"jsdoc-js/check-param-names": ["error", { checkDestructured: false }],
	"jsdoc-js/require-hyphen-before-param-description": ["error", "always"],
	"jsdoc-js/no-types": "error",
	"jsdoc-js/multiline-blocks": ["error", { noSingleLineBlocks: true, noZeroLineText: true, noFinalLineText: true, singleLineTags: [] }],
	"jsdoc-js/tag-lines": ["error", "never", { startLines: 1, endLines: 0 }],
	"jsdoc-js/check-alignment": "error",
};

export const layoutRules = {
	curly: ["error", "all"],
	"layout/padding-line-between-statements": [
		"error",
		{ blankLine: "always", prev: ["const", "let", "var"], next: "*" },
		{ blankLine: "always", prev: "*", next: ["const", "let", "var"] },
		{ blankLine: "any", prev: ["singleline-const", "singleline-let"], next: ["singleline-const", "singleline-let"] },
		{ blankLine: "always", prev: "*", next: ["if", "for", "while", "switch", "try", "return", "throw"] },
		{ blankLine: "always", prev: ["block-like", "multiline-expression"], next: "*" },
		{ blankLine: "always", prev: "*", next: ["function", "class", "interface", "type", "enum"] },
		{ blankLine: "always", prev: ["function", "class", "interface", "type", "enum"], next: "*" },
	],
	"layout/lines-between-class-members": ["error", "always", { exceptAfterSingleLine: true }],
};
