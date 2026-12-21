/// <reference types="vite/client" />

declare module "*.module.scss" {
	const classes: Readonly<Record<string, string>>;

	// SCSS Modules export their class map as the default export.
	// oxlint-disable-next-line import/no-default-export
	export default classes;
}
