import { describe, expect, it, jest } from "@jest/globals";

import {
  OUT_OF_CHI_MESSAGE,
  scheduleTransactionStatusToast,
  showTransactionSentToast,
  transactionSucceeded,
} from "../transaction-notifications";

describe("transaction notifications", () => {
  it("builds transaction actions from bracketed IPv6 dashboard URLs", () => {
    const showToast = jest.fn();

    showTransactionSentToast(
      showToast as Parameters<typeof showTransactionSentToast>[0],
      "http://[::1]:8080",
      {
        submitted: true,
        admission: "accepted",
        finalized: false,
        txHash: "ABC123",
      }
    );

    expect(showToast).toHaveBeenCalledWith(
      "Transaction sent.",
      "info",
      expect.objectContaining({
        action: {
          label: "View transaction",
          url: "http://[::1]:8080/explorer/tx/ABC123",
        },
      })
    );
  });

  it("explains an out-of-chi failure as a state change since the estimate", () => {
    const showToast = jest.fn();
    const failed = { submitted: true, admission: "accepted" as const, finalized: true, executionFailed: true, txHash: "ABC123" };

    for (const message of ["Out of chi.", "VmExecutionError('Out of chi.')"]) {
      scheduleTransactionStatusToast(
        showToast as Parameters<typeof scheduleTransactionStatusToast>[0],
        undefined,
        { ...failed, message },
        0,
        { failed: "Swap failed." }
      );
      expect(showToast).toHaveBeenLastCalledWith(
        "Swap failed.",
        "danger",
        expect.objectContaining({ detail: OUT_OF_CHI_MESSAGE })
      );
    }
    expect(OUT_OF_CHI_MESSAGE).toMatch(/state changed since the estimate/i);

    scheduleTransactionStatusToast(
      showToast as Parameters<typeof scheduleTransactionStatusToast>[0],
      undefined,
      { ...failed, message: "AssertionError('Insufficient balance')" },
      0
    );
    expect(showToast).toHaveBeenLastCalledWith(
      "Transaction failed.",
      "danger",
      expect.objectContaining({ detail: "AssertionError('Insufficient balance')" })
    );

    scheduleTransactionStatusToast(
      showToast as Parameters<typeof scheduleTransactionStatusToast>[0],
      undefined,
      { submitted: true, admission: "rejected", finalized: false, txHash: "ABC123", message: "  " },
      0
    );
    expect(showToast).toHaveBeenLastCalledWith(
      "Transaction failed.",
      "danger",
      expect.objectContaining({ detail: "ABC123" })
    );
  });

  it("reports finalized execution failures even without an error message", () => {
    const showToast = jest.fn();
    const failed = { submitted: true, admission: "accepted" as const, finalized: true, executionFailed: true, txHash: "FAIL" };

    expect(transactionSucceeded(failed)).toBe(false);
    scheduleTransactionStatusToast(showToast, undefined, failed, 0);
    expect(showToast).toHaveBeenCalledWith(
      "Transaction failed.",
      "danger",
      expect.objectContaining({ detail: "FAIL" })
    );
  });

  it("reports unknown admission as pending even when the node returned a message", () => {
    const showToast = jest.fn();
    const pending = { submitted: true, admission: "unknown" as const, finalized: false, txHash: "DUP", message: "tx already exists in mempool" };

    expect(transactionSucceeded(pending)).toBe(false);
    expect(showTransactionSentToast(showToast, undefined, pending)).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
    scheduleTransactionStatusToast(showToast, undefined, pending, 0);
    expect(showToast).toHaveBeenCalledWith(
      "Transaction pending.",
      "info",
      expect.objectContaining({ detail: "DUP" })
    );
  });

  it("reports a pre-admission refusal even when the node echoes the hash", () => {
    const showToast = jest.fn();
    const refusal = { submitted: false, admission: "unknown" as const, finalized: false, txHash: "HASH", message: "mempool is full" };

    expect(transactionSucceeded(refusal)).toBe(false);
    scheduleTransactionStatusToast(showToast, undefined, refusal, 0);
    expect(showToast).toHaveBeenCalledWith(
      "Transaction failed.",
      "danger",
      expect.objectContaining({ detail: "mempool is full" })
    );
  });

  it("lets a successful committed receipt settle a retry even when admission was rejected", () => {
    const showToast = jest.fn();
    const result = { submitted: false, admission: "rejected" as const, finalized: true, txHash: "HASH" };

    expect(transactionSucceeded(result)).toBe(true);
    scheduleTransactionStatusToast(showToast, undefined, result, 0);
    expect(showToast).toHaveBeenCalledWith("Transaction finalized.", "success", expect.any(Object));
  });
});
