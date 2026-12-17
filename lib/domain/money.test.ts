import { describe, expect, it } from "vitest";
import { allocateEvenly, currencyExponent, formatMoney, parseAmount, toInputValue } from "./money";

describe("parseAmount", function parseAmountSuite() {
    it.each([
        ["1250", 125000],
        ["1250.5", 125050],
        ["1250,5", 125050],
        ["1,250.50", 125050],
        ["1.250,50", 125050],
        ["1,250", 125000],
        ["1.250", 125000],
        ["$ 12.99", 1299],
        ["0.01", 1],
        ["1 250,00", 125000],
        [",50", 50],
    ])("parses %s as %d minor units (USD)", function parsesUsd(input, expected) {
        expect(parseAmount(input, "USD")).toBe(expected);
    });

    it.each(["", "abc", "0", "0,00", "-5", "1,2,3", "0.001", "1.2.3", "01,000"])("rejects %j", function rejects(input) {
        expect(parseAmount(input, "USD")).toBeNull();
    });

    it("treats every separator as grouping for zero-decimal currencies", function zeroDecimal() {
        expect(currencyExponent("JPY")).toBe(0);
        expect(parseAmount("1,500", "JPY")).toBe(1500);
        expect(parseAmount("1.5", "JPY")).toBeNull();
    });
});

describe("allocateEvenly", function allocateSuite() {
    it("hands the remainder to the first parts", function remainder() {
        expect(allocateEvenly(100, 3)).toEqual([34, 33, 33]);
        expect(allocateEvenly(125000, 4)).toEqual([31250, 31250, 31250, 31250]);
    });

    it("always sums to the total (property sweep)", function sweep() {
        for (let total = 0; total < 2000; total += 7) {
            for (let count = 1; count <= 9; count++) {
                const parts = allocateEvenly(total, count);
                const sum = parts.reduce(function add(a, b) {
                    return a + b;
                }, 0);

                expect(sum).toBe(total);
                expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
            }
        }
    });

    it("rejects invalid input", function invalid() {
        expect(function zeroCount() {
            allocateEvenly(10, 0);
        }).toThrow(RangeError);
        expect(function fractional() {
            allocateEvenly(10.5, 2);
        }).toThrow(RangeError);
    });
});

describe("formatting", function formattingSuite() {
    it("round-trips input values", function roundTrip() {
        expect(toInputValue(125050, "USD")).toBe("1250.5");
        expect(toInputValue(125000, "USD")).toBe("1250");
        expect(toInputValue(1500, "JPY")).toBe("1500");
    });

    it("drops decimals for whole amounts", function wholeAmounts() {
        expect(formatMoney(125000, "USD", "en-US")).toBe("$1,250");
        expect(formatMoney(31250, "USD", "en-US")).toBe("$312.50");
    });
});
