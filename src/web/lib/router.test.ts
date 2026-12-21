import { describe, expect, test } from "vitest";

import { groupPath, joinPath, toRoute } from "./router";

describe("toRoute", () => {
	test.each([
		["/", { kind: "home" }],
		["", { kind: "home" }],
		["/account", { kind: "account" }],
		["/account/", { kind: "account" }],
		["/reset", { kind: "reset" }],
		["/reset/extra", { kind: "not-found" }],
		["/groups/abc", { kind: "group", groupId: "abc" }],
		["/join/s3cret", { kind: "join", token: "s3cret" }],
		["/join/a%20b", { kind: "join", token: "a b" }],
		["/join/%E0%A4%A", { kind: "join", token: "%E0%A4%A" }],
		["/groups", { kind: "not-found" }],
		["/groups/abc/extra", { kind: "not-found" }],
		["/account/extra", { kind: "not-found" }],
		["/elsewhere", { kind: "not-found" }],
	] as const)("%j leads to %j", (path, route) => {
		expect(toRoute(path)).toEqual(route);
	});

	test("the paths the app writes lead back to the same place", () => {
		expect(toRoute(groupPath("a/b c"))).toEqual({ kind: "group", groupId: "a/b c" });
		expect(toRoute(joinPath("x?y#z"))).toEqual({ kind: "join", token: "x?y#z" });
	});
});
