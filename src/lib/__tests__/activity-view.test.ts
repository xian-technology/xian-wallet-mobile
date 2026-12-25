import {
  activityFacts,
  activityReceipt,
  activityStatus,
  activitySubtitle,
  activityTime,
  failureMessage,
  formatArgument,
  groupByDay,
  otherArguments,
  shortHash
} from "../activity-view";
import type { TxHistoryRecord } from "../rpc-client";

const sender = "a".repeat(64);
const alice = "b".repeat(64);

function tx(contract: string, fn: string, kwargs: Record<string, unknown> = {}, rest: Partial<TxHistoryRecord> = {}): TxHistoryRecord {
  return { tx_hash: "HASH", sender, contract, function: fn, success: true, payload: { kwargs }, ...rest } as TxHistoryRecord;
}

const labelled = (facts: Array<{ label: string; value: string | null }>) => Object.fromEntries(facts.map(({ label, value }) => [label, value]));

describe("what a transaction did", () => {
  it.each([
    [tx("currency", "transfer", { amount: { __fixed__: "1.5" }, to: alice }), "1.5 XIAN to bbbbbb…bbbb"],
    [tx("con_token", "approve", { amount: 7, to: "con_dex" }), "7 con_token for con_dex"],
    [tx("con_dex", "swapExactTokensForTokens", { amountIn: 3, src: "currency", path: [1] }), "3 XIAN"],
    [tx("con_dex", "addLiquidity", { tokenA: "currency", tokenB: "con_token" }), "XIAN / con_token"],
    [tx("token_factory", "create_token", { token_name: "Rose", token_symbol: "RSE" }), "RSE"],
    [tx("con_native_shielded_pool", "pay", { record: "secret" }), "Public fee payer · aaaaaaaa…aaaaaa"],
    [tx("con_chat", "post", { text: "hi" }), "con_chat.post"],
    [tx("currency", "transfer"), "currency.transfer"]
  ])("reads in one line", (record, line) => {
    expect(activitySubtitle(record)).toBe(line);
  });

  it("tells a transfer with both addresses in full and leaves out what was not given", () => {
    expect(labelled(activityFacts(tx("con_token", "transfer", { amount: 2, to: alice })))).toEqual({
      Amount: "2 con_token", From: sender, To: alice
    });
  });

  it("tells the pools a swap passes, which the DEX names by number", () => {
    const swap = tx("con_dex", "swapExactTokensForTokens", { amountIn: 3, amountOutMin: 2.5, src: "con_a", path: [1, { __big_int__: "7" }], to: sender, deadline: 9 });
    expect(labelled(activityFacts(swap))).toEqual({
      "Amount in": "3 con_a", "Least received": "2.5", Route: "Pool 1 → Pool 7", Recipient: sender
    });
    expect(labelled(otherArguments(swap))).toEqual({ deadline: "9" });
  });

  it("tells pool changes and new tokens", () => {
    expect(labelled(activityFacts(tx("con_dex", "removeLiquidity", { tokenA: "con_a", tokenB: "con_b", liquidity: 4 })))).toEqual({
      Pair: "con_a / con_b", Liquidity: "4"
    });
    expect(labelled(activityFacts(tx("token_factory", "create_token", { token_name: "Rose", token_symbol: "RSE", token_contract: "con_rose", initial_supply: 1000000 })))).toMatchObject({
      Name: "Rose", Symbol: "RSE", Contract: "con_rose"
    });
  });

  it("keeps a private payment's record to itself", () => {
    const payment = tx("con_native_shielded_pool", "pay", { record: "secret" });
    expect(JSON.stringify([activityFacts(payment), otherArguments(payment), activityReceipt(payment), activitySubtitle(payment)])).not.toContain("secret");
  });

  it("lists every argument of a call it does not know", () => {
    expect(labelled(otherArguments(tx("con_chat", "post", { text: "hi", tags: ["a"], big: { __big_int__: "12" }, none: null })))).toEqual({
      text: "hi", tags: '["a"]', big: "12", none: "—"
    });
  });
});

describe("when it happened", () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const at = (created_at: unknown) => tx("con_a", "b", {}, { created_at } as Partial<TxHistoryRecord>);

  it("reads seconds, milliseconds and dates", () => {
    expect(activityTime(at(1_700_000_000))).toBe(1_700_000_000_000);
    expect(activityTime(at(1_700_000_000_000))).toBe(1_700_000_000_000);
    expect(activityTime(at("2026-12-23T10:00:00Z"))).toBe(Date.parse("2026-12-23T10:00:00Z"));
    expect(activityTime(at("soon"))).toBeNull();
    expect(activityTime(at(undefined))).toBeNull();
  });

  it("groups by day in the order given", () => {
    const hour = 3_600_000;
    const days = groupByDay([at(now - hour), at(now - 2 * hour), at(now - 24 * hour), at(now - 72 * hour), at(undefined)], now);
    expect(days.map(([day, txs]) => [day, txs.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      [new Date(now - 72 * hour).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }), 1],
      ["Earlier", 1]
    ]);
  });
});

describe("how it went", () => {
  it.each([
    [{ success: true, block_height: 4 }, "Success"],
    [{ success: false, block_height: 4 }, "Failed"],
    [{ success: false, local: true, local_status: "pending" }, "Pending"],
    [{ success: true, local: true, local_status: "finalized" }, "Finalized"],
    [{ success: true, local: true, local_status: "accepted" }, "Accepted"],
    [{ success: false, local: true, local_status: "failed" }, "Failed"]
  ])("reads %j as %s", (fields, status) => {
    expect(activityStatus(tx("con_a", "b", {}, fields as Partial<TxHistoryRecord>))).toBe(status);
  });

  it("gives the reason of a failure only", () => {
    const failed = (result: unknown, success = false) => failureMessage(tx("con_a", "b", {}, { success, result } as Partial<TxHistoryRecord>));
    expect(failed("no funds")).toBe("no funds");
    expect(failed({ error: "no funds" })).toBe("no funds");
    expect(failed({ code: 1 })).toBe('{"code":1}');
    expect(failed(null)).toBeNull();
    expect(failed("fine", true)).toBeNull();
  });

  it("lists the receipt without what is not known yet", () => {
    expect(labelled(activityReceipt(tx("con_a", "b")))).toEqual({ Hash: "HASH", Call: "con_a.b" });
    expect(labelled(activityReceipt(tx("con_a", "b", {}, { block_height: 0, chi_used: 12 } as Partial<TxHistoryRecord>)))).toEqual({
      Hash: "HASH", Call: "con_a.b", Block: "0", "Chi used": "12"
    });
  });
});

it("shortens only what is long, and survives values it cannot write down", () => {
  expect(shortHash("abc")).toBe("abc");
  expect(shortHash(sender, 4, 2)).toBe("aaaa…aa");
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  expect(formatArgument(loop)).toBe("[object Object]");
});

it("shortens from the first length at which that saves room", () => {
  expect(shortHash("a".repeat(17))).toBe("a".repeat(17));
  expect(shortHash("a".repeat(18))).toBe("aaaaaaaa…aaaaaa");
});

it("shows hashes, calls and unknown arguments in the fixed-width type", () => {
  const post = tx("con_chat", "post", { text: "hi" });
  expect(activityReceipt(post).filter(({ mono }) => mono).map(({ label }) => label)).toEqual(["Hash", "Call"]);
  expect(otherArguments(post)).toEqual([{ label: "text", value: "hi", mono: true }]);
});

it("prefers what was asked for over the least accepted in a pool deposit", () => {
  const facts = (kwargs: Record<string, unknown>) => labelled(activityFacts(tx("con_dex", "addLiquidity", kwargs)));
  expect(facts({ amountADesired: 5, amountA: 4, amountBDesired: 7, amountB: 6 })).toEqual({ "Amount A": "5", "Amount B": "7" });
  expect(facts({ amountADesired: 0, amountA: 4 })).toEqual({ "Amount A": "0" });
  expect(facts({ tokenA: "con_a" })).toEqual({});
});

it("keeps a local transaction pending only until it is in a block", () => {
  const local = { local: true, local_status: "pending" } as Partial<TxHistoryRecord>;
  expect(activityStatus(tx("currency", "transfer", {}, local))).toBe("Pending");
  expect(activityStatus(tx("currency", "transfer", {}, { ...local, block_height: 4 }))).toBe("Success");
});

it("takes a wrapped number only when it holds one", () => {
  expect(formatArgument({ __fixed__: 2.5 })).toBe("2.5");
  expect(formatArgument({ __time__: [2026, 12, 23, 6, 23, 59, 735000] })).toBe("2026-12-23 06:23:59 UTC");
  expect(formatArgument({ limit: 90071992547409930n })).toBe('{"limit":90071992547409930}');
  expect(formatArgument({ __time__: "soon" })).toBe('{"__time__":"soon"}');
  expect(formatArgument({ __big_int__: "90071992547409931" })).toBe("90071992547409931");
  expect(formatArgument({ __fixed__: true })).toBe('{"__fixed__":true}');
});
