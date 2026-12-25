import { fixed, parseContractJson } from "@xian-tech/client";

export type RuntimeFixed = { __fixed__: string };
export type RuntimeNumeric = number | bigint | RuntimeFixed;

const INTEGER_PATTERN = /^-?\d+$/;
const DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const DAY_SECONDS = 86_400;
const XIAN_ADDRESS_PATTERN = /^[0-9a-fA-F]{64}$/;
const XIAN_CONTRACT_NAME_PATTERN = /^(?:currency|con_[a-z0-9_]+)$/;

function safeBigIntToNumber(value: bigint): number | bigint {
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  const minSafe = BigInt(Number.MIN_SAFE_INTEGER);
  return value >= minSafe && value <= maxSafe ? Number(value) : value;
}

function normalizeDecimalText(value: string): string {
  return value.trim().replace(",", ".");
}

function parseFixedInput(value: string): RuntimeFixed | null {
  try {
    return fixed(normalizeDecimalText(value));
  } catch {
    return null;
  }
}

export function isRuntimeFixed(value: unknown): value is RuntimeFixed {
  return (
    typeof value === "object" &&
    value != null &&
    typeof (value as { __fixed__?: unknown }).__fixed__ === "string"
  );
}

export function formatRuntimeInput(value: RuntimeNumeric | null): string {
  if (value == null) {
    return "";
  }
  return isRuntimeFixed(value) ? value.__fixed__ : String(value);
}

export function isRecognizedXianRecipient(value: string): boolean {
  return (
    XIAN_ADDRESS_PATTERN.test(value) || XIAN_CONTRACT_NAME_PATTERN.test(value)
  );
}

export function parseIntegerInput(value: string): number | bigint | null {
  const trimmed = value.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = BigInt(trimmed);
  return parsed <= -(1n << 512n) || parsed >= (1n << 512n) ? null : safeBigIntToNumber(parsed);
}

export function parsePositiveIntegerInput(value: string): number | bigint | null {
  const parsed = parseIntegerInput(value);
  if (parsed == null) {
    return null;
  }
  if (typeof parsed === "bigint") {
    return parsed > 0n ? parsed : null;
  }
  return parsed > 0 ? parsed : null;
}

export function parseAmountInput(value: string): RuntimeNumeric | null {
  const trimmed = normalizeDecimalText(value);
  if (INTEGER_PATTERN.test(trimmed)) {
    return parsePositiveIntegerInput(trimmed);
  }
  const parsed = parseFixedInput(trimmed);
  if (parsed == null || parsed.__fixed__ === "0" || parsed.__fixed__.startsWith("-")) {
    return null;
  }
  return parsed;
}

function parseDecimalInput(value: string): RuntimeFixed {
  const parsed = parseFixedInput(value);
  if (parsed == null) throw new Error("Enter a number.");
  return parsed;
}

function parseJsonInput(value: string): ReturnType<typeof parseContractJson> {
  try {
    return parseContractJson(value);
  } catch {
    throw new Error('Enter JSON, like {"key": 1} or [1, 2].');
  }
}

/** Read as entered: contract time is UTC, with no time zone to convert from. */
function parseDatetimeInput(value: string): { __time__: number[] } {
  const parts = DATETIME_PATTERN.exec(value);
  if (!parts) throw new Error("Enter a date and time in UTC, like 2026-12-31 23:59.");
  return { __time__: parts.slice(1).map((part) => Number(part ?? 0)) };
}

function parseTimedeltaInput(value: string): { __delta__: [number, number] } {
  const seconds = parseIntegerInput(value);
  if (typeof seconds !== "number") throw new Error("Enter a whole number of seconds.");
  const days = Math.floor(seconds / DAY_SECONDS);
  return { __delta__: [days, seconds - days * DAY_SECONDS] };
}

/** What a typed argument is written like. The types are the contract's own annotations. */
const TYPED_INPUT_HINTS: Partial<Record<string, string>> = {
  "datetime.datetime": "2026-12-31 23:59 (UTC)",
  "datetime.timedelta": "seconds",
  bool: "true or false",
  dict: '{"key": 1}',
  list: "[1, 2]"
};

/** A contract may also say what a list or dict holds: "list[str]" is entered like "list". */
const baseType = (type: string): string => type.split("[", 1)[0]!.trim();

export const typedInputHint = (type: string): string => TYPED_INPUT_HINTS[baseType(type)] ?? `${type} value`;

export function parseTypedInput(value: string, type: string): unknown {
  const trimmed = value.trim();
  switch (baseType(type)) {
    case "int": {
      const integer = parseIntegerInput(trimmed);
      if (integer == null) throw new Error("Enter an integer within the 512-bit limit.");
      return integer;
    }
    case "decimal":
      return parseDecimalInput(trimmed);
    case "bool":
      if (!["true", "false"].includes(trimmed)) throw new Error("Enter true or false.");
      return trimmed === "true";
    case "dict":
    case "list":
      return parseJsonInput(trimmed);
    case "datetime.datetime":
      return parseDatetimeInput(trimmed);
    case "datetime.timedelta":
      return parseTimedeltaInput(trimmed);
    default:
      return trimmed;
  }
}
