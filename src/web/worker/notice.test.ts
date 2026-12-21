import { describe, expect, test } from "vitest";

import { noticeFrom } from "./notice";

const notice = { title: "Trip to the coast", body: "Beto added Dinner: $ 1.200,00", path: "/groups/g1", tag: "group-g1" };

describe("what the server sent this device", () => {
	test("is a notice when it has a title, words, a path of the app and a tag", () => {
		expect(noticeFrom(JSON.stringify(notice))).toEqual(notice);
	});

	test("keeps only what a notice is made of", () => {
		expect(noticeFrom(JSON.stringify({ ...notice, extra: "ignored" }))).toEqual(notice);
	});

	test.each([
		["nothing", undefined],
		["no JSON", "hello"],
		["a list", JSON.stringify([notice])],
		["a bare word", JSON.stringify("notice")],
		["null", "null"],
		["no title", JSON.stringify({ ...notice, title: "" })],
		["no words", JSON.stringify({ ...notice, body: undefined })],
		["a title that is no text", JSON.stringify({ ...notice, title: 7 })],
		["no tag", JSON.stringify({ ...notice, tag: "" })],
		["no path", JSON.stringify({ ...notice, path: "" })],
		["a path that is another site", JSON.stringify({ ...notice, path: "https://elsewhere.example/" })],
		["a path that names another host", JSON.stringify({ ...notice, path: "//elsewhere.example/" })],
		["a path that names another host with a backslash", JSON.stringify({ ...notice, path: "/\\elsewhere.example/" })],
		["a path with no slash", JSON.stringify({ ...notice, path: "groups/g1" })],
	])("is not a notice when it is %s", (_what, text) => {
		expect(noticeFrom(text)).toBeUndefined();
	});
});
