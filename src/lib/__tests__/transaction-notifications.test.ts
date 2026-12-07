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
        accepted: true,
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
    const failed = { submitted: true, accepted: true, finalized: true, executionFailed: true, txHash: "ABC123" };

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
      { submitted: true, accepted: false, finalized: false, txHash: "ABC123", message: "  " },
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
    const failed = { submitted: true, accepted: true, finalized: true, executionFailed: true, txHash: "FAIL" };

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
    const pending = { submitted: true, accepted: null, finalized: false, txHash: "DUP", message: "tx already exists in cache" };

    expect(transactionSucceeded(pending)).toBe(false);
    scheduleTransactionStatusToast(showToast, undefined, pending, 0);
    expect(showToast).toHaveBeenCalledWith(
      "Transaction pending.",
      "info",
      expect.objectContaining({ detail: "DUP" })
    );
  });
});
