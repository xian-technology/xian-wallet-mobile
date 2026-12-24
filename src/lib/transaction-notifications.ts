import type { ToastIcon, ToastTone, WalletContextValue } from "./wallet-context";
import type { SendOutcome } from "./rpc-client";

interface TransactionNotificationLabels {
  sent?: string;
  finalized?: string;
  accepted?: string;
  failed?: string;
}

type ShowToast = WalletContextValue["showToast"];

function transactionExplorerUrl(
  dashboardUrl: string | undefined,
  txHash: string | undefined
): string | undefined {
  const trimmedHash = txHash?.trim();
  const trimmedDashboard = dashboardUrl?.trim();
  if (!trimmedHash || !trimmedDashboard) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmedDashboard);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    const basePath = parsed.pathname.replace(/\/+$/, "");
    parsed.pathname = `${basePath}/explorer/tx/${encodeURIComponent(trimmedHash)}`;
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function truncateHash(hash: string): string {
  return hash.length > 20 ? `${hash.slice(0, 10)}...${hash.slice(-8)}` : hash;
}

export function transactionAction(dashboardUrl: string | undefined, txHash: string | undefined) {
  const url = transactionExplorerUrl(dashboardUrl, txHash);
  return url ? { label: "View transaction", url } : undefined;
}

/** Shown for a transaction that ran out of its estimated chi (plus margin). */
export const OUT_OF_CHI_MESSAGE =
  "Out of chi: the chain state changed since the estimate. Review the transaction and try again.";

function failureMessage(result: SendOutcome): string | undefined {
  const message = result.message?.trim();
  if (!message) return undefined;
  // Wallets supply the simulated chi plus a small margin, so running out of it means the
  // state moved between the estimate and execution.
  return /out of chi/i.test(message) ? OUT_OF_CHI_MESSAGE : message;
}

export function transactionFailed(result: SendOutcome): boolean {
  if (result.finalized) return result.executionFailed === true;
  return !result.submitted || result.admission === "rejected";
}

function finalStatus(
  result: SendOutcome,
  labels: TransactionNotificationLabels = {}
): {
  message: string;
  tone: ToastTone;
  icon: ToastIcon;
  detail?: string;
} {
  if (transactionFailed(result)) {
    return {
      message: labels.failed ?? "Transaction failed.",
      tone: "danger",
      icon: "danger",
      detail: failureMessage(result),
    };
  }
  if (result.finalized) {
    return {
      message: labels.finalized ?? "Transaction finalized.",
      tone: "success",
      icon: "success",
    };
  }
  if (result.admission === "accepted") {
    return {
      message: labels.accepted ?? "Transaction accepted.",
      tone: "success",
      icon: "success",
    };
  }
  return { message: "Transaction pending.", tone: "info", icon: "info" };
}

export function transactionSucceeded(result: SendOutcome): boolean {
  return !transactionFailed(result) && (result.finalized || result.admission === "accepted");
}

export function showTransactionSentToast(
  showToast: ShowToast,
  dashboardUrl: string | undefined,
  result: SendOutcome,
  labels: TransactionNotificationLabels = {}
): boolean {
  if (!result.submitted || (!result.finalized && result.admission !== "accepted")) {
    return false;
  }

  showToast(labels.sent ?? "Transaction sent.", "info", {
    icon: "info",
    detail: result.txHash ? truncateHash(result.txHash) : undefined,
    action: transactionAction(dashboardUrl, result.txHash),
    duration: 6000,
  });
  return true;
}

export function scheduleTransactionStatusToast(
  showToast: ShowToast,
  dashboardUrl: string | undefined,
  result: SendOutcome,
  delayMs: number,
  labels: TransactionNotificationLabels = {}
): ReturnType<typeof setTimeout> | null {
  const status = finalStatus(result, labels);
  const showStatusToast = () => {
    showToast(status.message, status.tone, {
      icon: status.icon,
      detail: status.detail ?? (result.txHash ? truncateHash(result.txHash) : undefined),
      action: transactionAction(dashboardUrl, result.txHash),
      duration: 6000,
    });
  };

  if (delayMs <= 0) {
    showStatusToast();
    return null;
  }

  return setTimeout(showStatusToast, delayMs);
}
