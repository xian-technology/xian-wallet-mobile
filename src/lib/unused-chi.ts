import { formatNumber } from "./format";

/**
 * What a chi limit costs beyond what the call needs. Since execution revision
 * 14 a paid transaction pays the chi it uses plus half of the chi it supplies
 * but leaves unused (rounded down, burned).
 */

/** Extra chi not worth a warning: half of the 10-chi margin a DEX adds to a swap. */
const ACCEPTED_EXTRA_CHI = 5;

export type UnusedChiSeverity = "none" | "caution" | "high";

export interface UnusedChiCost {
  supplied: number;
  estimated: number;
  /** Supplied chi the call leaves unused. */
  unused: number;
  /** What the unused chi costs: half of it, rounded down. */
  extraChi: number;
  /** none: at most ACCEPTED_EXTRA_CHI or half the margin; high: the extra at least doubles the fee. */
  severity: UnusedChiSeverity;
}

function isChiCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function unusedChiCost(input: {
  supplied: number;
  estimated: number;
  /** The margin the wallet itself would add for this call. */
  margin?: number;
}): UnusedChiCost | null {
  const { supplied, estimated, margin = 0 } = input;
  if (!isChiCount(supplied) || !isChiCount(estimated)) {
    return null;
  }
  const unused = Math.max(supplied - estimated, 0);
  const extraChi = Math.floor(unused / 2);
  const accepted = Math.max(ACCEPTED_EXTRA_CHI, Math.floor(margin / 2));
  const severity = extraChi <= accepted ? "none" : extraChi >= estimated ? "high" : "caution";
  return { supplied, estimated, unused, extraChi, severity };
}

/** A chi amount with its approximate XIAN cost at `chiRate` chi per XIAN. */
export function formatChiWithXian(value: number | bigint | null, chiRate: number | null): string {
  if (value == null) return "Not provided";
  const formatted = formatNumber(value);
  if (typeof value !== "number" || !chiRate) return formatted;
  return `${formatted} (~${formatNumber(value / chiRate)} XIAN)`;
}

/** What a fee fact says: its XIAN first, the chi it stands for behind. */
export function formatFee(chi: number | bigint | null, chiRate: number | null): string {
  if (chi == null) return "Not provided";
  const amount = `${formatNumber(chi)} chi`;
  return typeof chi === "number" && chiRate ? `${formatNumber(chi / chiRate)} XIAN (${amount})` : amount;
}

/** The sentence that tells the user what the unused chi costs, or null when nothing does. */
export function unusedChiWarning(cost: UnusedChiCost, chiRate: number | null): string | null {
  if (cost.severity === "none") {
    return null;
  }
  const extra = formatChiWithXian(cost.extraChi, chiRate);
  const needed = `${formatNumber(cost.estimated)} chi`;
  if (cost.severity === "high") {
    const multiple = formatNumber(Math.round(cost.supplied / cost.estimated));
    return `This chi limit is ${multiple}x what the call needs (${needed}). Half of unused chi is charged: about ${extra} extra.`;
  }
  return `This chi limit leaves ${formatNumber(cost.unused)} chi unused. Half of unused chi is charged: about ${extra} more than the call needs (${needed}).`;
}
