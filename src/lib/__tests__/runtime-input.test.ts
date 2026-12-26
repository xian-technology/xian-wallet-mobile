import { describe, expect, it } from "@jest/globals";

import {
  isRecognizedXianRecipient,
  parseAmountInput,
  parseIntegerInput,
  parsePositiveIntegerInput,
  parseTypedInput,
  typedInputHint
} from "../runtime-input";

describe("runtime-input", () => {
  it("parses large integers as bigint", () => {
    expect(parseIntegerInput("9007199254740993")).toBe(9007199254740993n);
    expect(parsePositiveIntegerInput("42")).toBe(42);
    expect(parsePositiveIntegerInput("0")).toBeNull();
  });

  it("parses amounts without forcing oversized integers through Number", () => {
    expect(parseAmountInput("12.5")).toEqual({ __fixed__: "12.5" });
    expect(parseAmountInput("12,5")).toEqual({ __fixed__: "12.5" });
    expect(parseAmountInput("9007199254740993")).toBe(9007199254740993n);
    expect(parseAmountInput("-1")).toBeNull();
    expect(parseAmountInput("nope")).toBeNull();
  });

  // The wallet shows a balance of a thousand as "1,000", so that must not be read as 1.
  it("refuses a comma that may separate thousands", () => {
    expect(parseAmountInput("1,000")).toBeNull();
    expect(parseAmountInput(" 12,345 ")).toBeNull();
    expect(() => parseTypedInput("999,999", "decimal")).toThrow("Enter a number.");
    expect(parseAmountInput("0,125")).toEqual({ __fixed__: "0.125" });
    expect(parseAmountInput("1,0000")).toEqual({ __fixed__: "1" });
  });

  it("reads a list or dict also when the contract says what it holds", () => {
    expect(parseTypedInput('["abc", "def"]', "list[str]")).toEqual(["abc", "def"]);
    expect(parseTypedInput('{"abc": 5}', "dict[str, int]")).toEqual({ abc: 5 });
    expect(() => parseTypedInput("abc", "list[str]")).toThrow("Enter JSON");
    expect(["list[str]", "dict[str, list[int]]", "bool", "str"].map(typedInputHint))
      .toEqual(["[1, 2]", '{"key": 1}', "true or false", "str value"]);
  });

  it("parses typed contract inputs conservatively", () => {
    expect(parseTypedInput("9007199254740993", "int")).toBe(9007199254740993n);
    expect(parseTypedInput("0.5", "decimal")).toEqual({ __fixed__: "0.5" });
    expect(parseTypedInput("5", "decimal")).toEqual({ __fixed__: "5" });
    expect(parseTypedInput("true", "bool")).toBe(true);
    expect(parseTypedInput(" false ", "bool")).toBe(false);
    expect(parseTypedInput("{\"mode\":\"fast\"}", "dict")).toEqual({ mode: "fast" });
    expect(parseTypedInput("[1,2,3]", "list")).toEqual([1, 2, 3]);
    expect(parseTypedInput("hello", "str")).toBe("hello");
  });

  it.each([
    ["2026-12-31 23:59", "datetime.datetime", { __time__: [2026, 12, 31, 23, 59, 0] }],
    ["2026-03-29T02:30:05", "datetime.datetime", { __time__: [2026, 3, 29, 2, 30, 5] }],
    ["90061", "datetime.timedelta", { __delta__: [1, 3661] }],
    ["-1", "datetime.timedelta", { __delta__: [-1, 86_399] }]
  ])("sends %j as a %s, in the contract's own time", (text, type, value) => {
    expect(parseTypedInput(text, type)).toEqual(value);
  });

  it.each([
    ["", "decimal"], ["5oops", "decimal"], ["{oops", "dict"], ["", "datetime.datetime"], ["tomorrow", "datetime.datetime"],
    ["", "datetime.timedelta"], ["1.5", "datetime.timedelta"]
  ])("says what to enter instead of %j for a %s", (text, type) => {
    expect(() => parseTypedInput(text, type)).toThrow(/^Enter /);
  });

  it.each(["", "treu", "1"])("rejects invalid boolean input %j", (input) => {
    expect(() => parseTypedInput(input, "bool")).toThrow("Enter true or false.");
  });

  it("preserves nested contract numbers before JSON can round them", () => {
    const nested = parseTypedInput('[1.000000000000000000000000000001,9007199254740993,"1.23"]', "list");
    expect(nested).toEqual([{ __fixed__: "1.000000000000000000000000000001" }, { __big_int__: "9007199254740993" }, "1.23"]);
  });

  it("recognizes normal Xian recipients without requiring extra confirmation", () => {
    expect(isRecognizedXianRecipient("ab".repeat(32))).toBe(true);
    expect(isRecognizedXianRecipient("currency")).toBe(true);
    expect(isRecognizedXianRecipient("con_bridge_1")).toBe(true);
    expect(isRecognizedXianRecipient("con_Bridge_1")).toBe(false);
    expect(isRecognizedXianRecipient("qwe")).toBe(false);
    expect(isRecognizedXianRecipient("external:abc123")).toBe(false);
    expect(isRecognizedXianRecipient("0xabc123")).toBe(false);
  });
});
