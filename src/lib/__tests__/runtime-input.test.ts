import { describe, expect, it } from "@jest/globals";

import {
  isRecognizedXianRecipient,
  parseAmountInput,
  parseIntegerInput,
  parsePositiveIntegerInput,
  parseTypedInput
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
