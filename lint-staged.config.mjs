export default {
	"*.{js,mjs,cjs,ts,tsx}": ["oxlint --deny-warnings", "prettier --check"],
	"*.scss": ["stylelint --max-warnings 0", "prettier --check"],
	"*.{json,jsonc,yaml,yml,md,html}": "prettier --check",
};
