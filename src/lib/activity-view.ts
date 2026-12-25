import { formatBalance, formatNumber, jsonText } from "./format";
import type { TxHistoryRecord } from "./rpc-client";
import { classifyTx, txHistoryKwargs, type TxCategory } from "./tx-classify";

type Kwargs = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The base token has no contract name anyone knows it by. */
const tokenName = (contract: string): string => (contract === "currency" ? "XIAN" : contract);

export function shortHash(hash: string, head = 8, tail = 6): string {
  return hash.length > head + tail + 3 ? `${hash.slice(0, head)}…${hash.slice(-tail)}` : hash;
}

export function activityTime(tx: TxHistoryRecord): number | null {
  const raw = tx.created_at ?? tx.block_time;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  const parsed = typeof raw === "string" ? Date.parse(raw) : NaN;
  return Number.isNaN(parsed) ? null : parsed;
}

/** The day a transaction belongs to, as a heading in the list. */
export function activityDay(tx: TxHistoryRecord, now = Date.now()): string {
  const time = activityTime(tx);
  return time === null ? "Earlier" : dayName(time, now);
}

export function timeOfDay(time: number): string {
  return new Date(time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function dayName(time: number, now = Date.now()): string {
  const day = new Date(time);
  const daysAgo = (days: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() - days);
    return date.toDateString();
  };
  if (day.toDateString() === daysAgo(0)) return "Today";
  if (day.toDateString() === daysAgo(1)) return "Yesterday";
  return day.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** Transactions come sorted, newest first. */
export function groupByDay(txs: TxHistoryRecord[], now = Date.now()): Array<[day: string, txs: TxHistoryRecord[]]> {
  const days = new Map<string, TxHistoryRecord[]>();
  for (const tx of txs) {
    const day = activityDay(tx, now);
    days.set(day, [...(days.get(day) ?? []), tx]);
  }
  return [...days];
}

/** A contract's own encoding of numbers beyond the reach of JSON. */
function wrappedNumber(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const { __fixed__: fixed, __big_int__: bigInt } = value as Kwargs;
  if (typeof fixed === "string" || typeof fixed === "number") return String(fixed);
  return typeof bigInt === "string" ? bigInt : null;
}

/** A contract's own encoding of a moment: year, month, day, hour, minute, second, microsecond. Shown in the UTC it is entered in. */
function contractTime(value: object): string | null {
  const parts = (value as Record<string, unknown>).__time__;
  if (!Array.isArray(parts) || !parts.every(Number.isInteger)) return null;
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0] = parts as number[];
  const two = (...units: number[]) => units.map((unit) => String(unit).padStart(2, "0"));
  return `${[year, ...two(month, day)].join("-")} ${two(hour, minute, second).join(":")} UTC`;
}

export function formatArgument(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "object") return String(value);
  try {
    return wrappedNumber(value) ?? contractTime(value) ?? jsonText(value);
  } catch {
    return String(value);
  }
}

function formatAmount(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "bigint" || typeof value === "number") return formatNumber(value);
  const written = formatArgument(value).trim();
  return written ? formatBalance(written, 18) : null;
}

export function isLocalUnindexed(tx: TxHistoryRecord): boolean {
  return tx.local === true && tx.block_height == null;
}

export type ActivityStatus = "Pending" | "Accepted" | "Finalized" | "Success" | "Failed";

export function activityStatus(tx: TxHistoryRecord): ActivityStatus {
  if (isLocalUnindexed(tx)) {
    if (tx.local_status === "pending") return "Pending";
    if (tx.success) return tx.local_status === "finalized" ? "Finalized" : "Accepted";
  }
  return tx.success ? "Success" : "Failed";
}

const amountOf = (tx: TxHistoryRecord, kwargs: Kwargs): string | null => {
  const amount = formatAmount(kwargs.amount);
  return amount && `${amount} ${tokenName(tx.contract)}`;
};

const transferTo = (preposition: string) => (tx: TxHistoryRecord, kwargs: Kwargs): string => {
  const amount = amountOf(tx, kwargs);
  const to = text(kwargs.to);
  return amount ? `${amount}${to ? ` ${preposition} ${shortHash(to, 6, 4)}` : ""}` : "";
};

/** The DEX names the pools a swap passes, by number; the call does not name the token that comes out. */
const routeOf = (kwargs: Kwargs): string =>
  Array.isArray(kwargs.path) ? kwargs.path.map((pool) => `Pool ${formatArgument(pool)}`).join(" → ") : "";

const amountIn = (kwargs: Kwargs): string => `${formatAmount(kwargs.amountIn) ?? ""} ${tokenName(text(kwargs.src))}`.trim();

const pair = (_tx: TxHistoryRecord, kwargs: Kwargs): string =>
  text(kwargs.tokenA) && text(kwargs.tokenB) ? `${tokenName(text(kwargs.tokenA))} / ${tokenName(text(kwargs.tokenB))}` : "";

export interface ActivityFact {
  label: string;
  value: string | null;
  mono?: boolean;
}

type Describe<T> = (tx: TxHistoryRecord, kwargs: Kwargs) => T;

/** How each kind of call reads in the list and in detail, and the arguments that covers. */
interface CategoryView {
  subtitle: Describe<string>;
  facts: Describe<ActivityFact[]>;
  args: string[];
}

const transfer: CategoryView = {
  subtitle: transferTo("to"),
  facts: (tx, kwargs) => [
    { label: "Amount", value: amountOf(tx, kwargs) },
    { label: "From", value: tx.sender, mono: true },
    { label: "To", value: text(kwargs.to), mono: true },
    { label: "On behalf of", value: text(kwargs.main_account), mono: true }
  ],
  args: ["amount", "to", "main_account"]
};

const swap: CategoryView = {
  subtitle: (_tx, kwargs) => amountIn(kwargs),
  facts: (_tx, kwargs) => [
    { label: "Amount in", value: amountIn(kwargs) },
    { label: "Least received", value: formatAmount(kwargs.amountOutMin) },
    { label: "Route", value: routeOf(kwargs) },
    { label: "Recipient", value: text(kwargs.to), mono: true }
  ],
  args: ["amountIn", "amountOutMin", "src", "path", "to"]
};

const pool = (args: string[]): CategoryView => ({
  subtitle: pair,
  facts: (tx, kwargs) => [
    { label: "Pair", value: pair(tx, kwargs) },
    { label: "Amount A", value: formatAmount(kwargs.amountADesired ?? kwargs.amountA) },
    { label: "Amount B", value: formatAmount(kwargs.amountBDesired ?? kwargs.amountB) },
    { label: "Liquidity", value: formatAmount(kwargs.liquidity) }
  ],
  args: ["tokenA", "tokenB", "amountAMin", "amountBMin", "to", "deadline", ...args]
});

const VIEWS: Record<TxCategory, CategoryView> = {
  send: transfer,
  receive: transfer,
  approve: {
    subtitle: transferTo("for"),
    facts: (tx, kwargs) => [
      { label: "Amount", value: amountOf(tx, kwargs) },
      { label: "Spender", value: text(kwargs.to), mono: true },
      { label: "Owner", value: tx.sender, mono: true }
    ],
    args: ["amount", "to"]
  },
  swap,
  add_liquidity: pool(["amountADesired", "amountBDesired", "amountA", "amountB", "feeBps"]),
  remove_liquidity: pool(["liquidity"]),
  create_token: {
    subtitle: (_tx, kwargs) => text(kwargs.token_symbol) || text(kwargs.token_name),
    facts: (_tx, kwargs) => [
      { label: "Name", value: text(kwargs.token_name) },
      { label: "Symbol", value: text(kwargs.token_symbol) },
      { label: "Contract", value: text(kwargs.token_contract), mono: true },
      { label: "Initial supply", value: formatAmount(kwargs.initial_supply) }
    ],
    args: ["token_contract", "token_name", "token_symbol", "initial_supply", "token_logo_url", "token_logo_svg", "token_website", "initial_holder", "operator_address"]
  },
  // A private payment's record is not shown anywhere: it is what the pool keeps shielded.
  private_xian: {
    subtitle: (tx) => `Public fee payer · ${shortHash(tx.sender)}`,
    facts: (tx) => [{ label: "Public fee payer", value: tx.sender, mono: true }],
    args: ["record"]
  },
  contract: { subtitle: () => "", facts: () => [], args: [] }
};

export function activitySubtitle(tx: TxHistoryRecord): string {
  return VIEWS[classifyTx(tx).category].subtitle(tx, txHistoryKwargs(tx)) || `${tx.contract}.${tx.function}`;
}

const known = (facts: ActivityFact[]): ActivityFact[] => facts.filter(({ value }) => Boolean(value));

export function activityFacts(tx: TxHistoryRecord): ActivityFact[] {
  return known(VIEWS[classifyTx(tx).category].facts(tx, txHistoryKwargs(tx)));
}

/** The arguments the facts above do not already tell. */
export function otherArguments(tx: TxHistoryRecord): ActivityFact[] {
  const told = VIEWS[classifyTx(tx).category].args;
  return Object.entries(txHistoryKwargs(tx))
    .filter(([name]) => !told.includes(name))
    .map(([label, value]) => ({ label, value: formatArgument(value), mono: true }));
}

export function activityReceipt(tx: TxHistoryRecord): ActivityFact[] {
  const time = activityTime(tx);
  return known([
    { label: "Hash", value: tx.tx_hash, mono: true },
    { label: "Call", value: `${tx.contract}.${tx.function}`, mono: true },
    { label: "Block", value: tx.block_height == null ? null : String(tx.block_height) },
    { label: "Chi used", value: tx.chi_used == null ? null : formatNumber(Number(tx.chi_used)) },
    { label: "Time", value: time === null ? null : new Date(time).toLocaleString() }
  ]);
}

export function failureMessage(tx: TxHistoryRecord): string | null {
  if (tx.success || !tx.result) return null;
  if (typeof tx.result !== "object") return String(tx.result);
  const { error, message, result } = tx.result as Kwargs;
  const reason = error ?? message ?? result;
  return typeof reason === "string" ? reason : formatArgument(tx.result);
}
