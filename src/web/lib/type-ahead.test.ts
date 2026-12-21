import { describe, expect, test } from "vitest";

import { nextStartingWith } from "./type-ahead";

const options = [{ text: "Comida" }, { text: "Alquiler" }, { text: "compras" }, { text: "Ómnibus" }];
const plain = { ctrlKey: false, metaKey: false, altKey: false };

describe("typing a letter in a list", () => {
	test.each([
		["c", 0, 2],
		["C", 0, 2],
		["c", 2, 0],
		["a", 3, 1],
		["ó", 0, 3],
		["c", 1, 2],
	])("%j from option %d jumps to option %d", (key, current, index) => {
		expect(nextStartingWith(options, current, { key, ...plain })).toBe(index);
	});

	test("the only option with its letter is found from itself", () => {
		expect(nextStartingWith(options, 1, { key: "a", ...plain })).toBe(1);
	});

	test.each([
		["a letter no option starts with", { key: "z", ...plain }],
		["a space, which picks", { key: " ", ...plain }],
		["a named key", { key: "Enter", ...plain }],
		["a letter with Control", { key: "c", ...plain, ctrlKey: true }],
		["a letter with Command", { key: "c", ...plain, metaKey: true }],
		["a letter with Alt", { key: "c", ...plain, altKey: true }],
	])("%s jumps nowhere", (_case, key) => {
		expect(nextStartingWith(options, 0, key)).toBeUndefined();
	});

	test("an empty list has nowhere to jump", () => {
		expect(nextStartingWith([], 0, { key: "c", ...plain })).toBeUndefined();
	});
});
