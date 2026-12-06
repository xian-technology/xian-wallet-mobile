import { classifyTx } from "../tx-classify";
import type { TxHistoryRecord } from "../rpc-client";

const tx = (contract: string, fn: string, kwargs: Record<string, unknown> = {}) => ({ contract, function: fn, payload: { kwargs } } as TxHistoryRecord);
it.each([["deposit", "Private XIAN deposit"], ["pay", "Private XIAN payment"], ["withdraw", "Private XIAN withdrawal"]])("names the public pool %s receipt", (fn, label) => {
  expect(classifyTx(tx("con_native_shielded_pool", fn))).toMatchObject({ category: "private_xian", label });
  expect(classifyTx(tx("con_lookalike", fn)).category).toBe("contract");
});
it("recognizes only native allowances for the actual private pool", () => {
  expect(classifyTx(tx("currency", "approve", { to: "con_native_shielded_pool" })).label).toBe("Private XIAN deposit allowance");
  expect(classifyTx(tx("con_other", "approve", { to: "con_native_shielded_pool" })).label).toBe("Approve");
});
