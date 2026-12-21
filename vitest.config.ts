import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			{
				test: {
					name: "unit",
					environment: "node",
					include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts"],
				},
			},
			{
				test: {
					name: "policies",
					environment: "node",
					include: ["tests/policies/**/*.test.ts"],
				},
			},
		],
		coverage: {
			provider: "v8",
			include: ["src/core/**", "src/platform/**", "src/server/**"],
			exclude: ["**/*.test.ts"],
		},
	},
});
