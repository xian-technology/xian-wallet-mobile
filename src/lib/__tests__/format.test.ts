import { describe, expect, it } from "@jest/globals";

import { formatBalance, formatNumber, jsonText } from "../format";

describe("formatBalance", () => {
  it("truncates displayed decimals instead of rounding balances", () => {
    expect(formatBalance("99659.39826748014", 2)).toBe("99,659.39");
    expect(formatBalance("999.999", 2)).toBe("999.99");
    expect(formatBalance("0.009", 2)).toBe("0");
  });

  it("keeps grouping and removes unnecessary trailing zeros", () => {
    expect(formatBalance("1234567.4000", 8)).toBe("1,234,567.4");
    expect(formatBalance("1234567.0000", 8)).toBe("1,234,567");
  });

  it("supports zero configured decimals without rounding up", () => {
    expect(formatBalance("999.999", 0)).toBe("999");
    expect(formatBalance("1000.1", 0)).toBe("1,000");
  });

  it("formats scientific notation without rounding", () => {
    expect(formatBalance("1.234567e5", 2)).toBe("123,456.7");
    expect(formatBalance("1.234567e-3", 5)).toBe("0.00123");
  });

  it("reads every way of writing a decimal, up to the largest exponent", () => {
    expect(formatBalance(".5", 2)).toBe("0.5");
    expect(formatBalance("5.", 2)).toBe("5");
    expect(formatBalance("12e-2", 4)).toBe("0.12");
    expect(formatBalance("0012", 0)).toBe("12");
    expect(formatBalance("1e1000", 0)).toHaveLength(1334);
    expect(formatBalance("1e1001", 0)).toBe("1e1001");
  });

  it("shows eight decimals when it is not told how many", () => {
    expect(formatBalance("0.1234567891", undefined)).toBe("0.12345678");
    expect(formatBalance("0.1234567891", 1.5)).toBe("0.12345678");
    expect(formatBalance("0.1234567891", 1)).toBe("0.1");
  });

  it("keeps the sign of a value and drops that of a zero", () => {
    expect(formatBalance("-1234.5", 2)).toBe("-1,234.5");
    expect(formatBalance("-5", 2)).toBe("-5");
    expect(formatBalance("-0.5", 2)).toBe("-0.5");
    expect(formatBalance("-0.001", 2)).toBe("0");
    expect(formatBalance("5e2", undefined)).toBe("500");
    expect(formatBalance("1e2000", 2)).toBe("1e2000");
  });

  it("writes a number the same whatever the device's language", () => {
    expect(formatNumber(1234.5)).toBe("1,234.5");
    expect(formatNumber(1234567n)).toBe("1,234,567");
    expect(formatNumber(0.123456789)).toBe("0.12345679");
    expect(formatNumber(2, { minimumFractionDigits: 2 })).toBe("2.00");
  });

  it("returns placeholder or raw text for missing and non-decimal balances", () => {
    expect(formatBalance(null, 2)).toBe("—");
    expect(formatBalance("", 2)).toBe("—");
    expect(formatBalance("not-a-number", 2)).toBe("not-a-number");
  });
});

describe("jsonText", () => {
  it("writes integers of any size as numbers, and text as text", () => {
    expect(jsonText({ to: "bob", amount: 90071992547409930n, less: [-(2n ** 70n), 1], note: "5n" }))
      .toBe('{"to":"bob","amount":90071992547409930,"less":[-1180591620717411303424,1],"note":"5n"}');
    expect(jsonText([1n], 2)).toBe("[\n  1\n]");
  });
});
