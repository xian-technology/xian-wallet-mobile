import type { TxHistoryPayload, TxHistoryRecord } from "./rpc-client";

export type TxCategory =
  | "send"
  | "receive"
  | "buy"
  | "sell"
  | "swap"
  | "add_liquidity"
  | "remove_liquidity"
  | "create_token"
  | "approve"
  | "private_xian"
  | "contract";

export interface TxClassification {
  category: TxCategory;
  label: string;
  /** Feather icon name */
  icon:
    | "arrow-up-right"
    | "arrow-down-left"
    | "trending-up"
    | "trending-down"
    | "repeat"
    | "plus-square"
    | "minus-square"
    | "star"
    | "shield"
    | "zap";
}

const DEX_CONTRACT = "con_dex";
const TOKEN_FACTORY_CONTRACT = "token_factory";

export function txHistoryPayload(tx: TxHistoryRecord): TxHistoryPayload | null {
  if (typeof tx.payload === "string") {
    try {
      const parsed = JSON.parse(tx.payload) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as TxHistoryPayload)
        : null;
    } catch {
      return null;
    }
  }
  return tx.payload ?? null;
}

export function txHistoryKwargs(tx: TxHistoryRecord): Record<string, unknown> {
  return txHistoryPayload(tx)?.kwargs ?? {};
}

export function classifyTx(tx: TxHistoryRecord): TxClassification {
  const contract = tx.contract ?? "";
  const fn = tx.function ?? "";
  const kwargs = txHistoryKwargs(tx);

  if (contract === "con_native_shielded_pool") {
    const label = fn === "deposit" ? "Private XIAN deposit" : fn === "pay" ? "Private XIAN payment" : fn === "withdraw" ? "Private XIAN withdrawal" : null;
    if (label) return { category: "private_xian", label, icon: "shield" };
  }
  if (contract === "currency" && fn === "approve" && kwargs.to === "con_native_shielded_pool")
    return { category: "approve", label: "Private XIAN deposit allowance", icon: "shield" };

  if (contract === TOKEN_FACTORY_CONTRACT && fn === "create_token") {
    return { category: "create_token", label: "Create token", icon: "star" };
  }

  if (contract === DEX_CONTRACT) {
    if (fn === "addLiquidity") {
      return { category: "add_liquidity", label: "Add liquidity", icon: "plus-square" };
    }
    if (fn === "removeLiquidity") {
      return { category: "remove_liquidity", label: "Remove liquidity", icon: "minus-square" };
    }
    if (fn.startsWith("swap")) {
      const src = typeof kwargs.src === "string" ? (kwargs.src as string) : null;
      const path = Array.isArray(kwargs.path) ? (kwargs.path as unknown[]) : null;
      const last = path && path.length > 0 ? path[path.length - 1] : null;
      if (src === "currency") {
        return { category: "buy", label: "Buy", icon: "trending-up" };
      }
      if (typeof last === "string" && last === "currency") {
        return { category: "sell", label: "Sell", icon: "trending-down" };
      }
      return { category: "swap", label: "Swap", icon: "repeat" };
    }
  }

  if (fn === "transfer" || fn === "transfer_from") {
    return { category: "send", label: fn === "transfer_from" ? "Transfer from" : "Send", icon: "arrow-up-right" };
  }
  if (fn === "approve") {
    return { category: "approve", label: "Approve", icon: "shield" };
  }

  return { category: "contract", label: "Contract call", icon: "zap" };
}
