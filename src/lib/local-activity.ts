import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SendOutcome, TxHistoryRecord } from "./rpc-client";

const LOCAL_ACTIVITY_KEY = "xian_local_activity";
const MAX_LOCAL_ACTIVITY_PER_NETWORK = 50;
let activityWriteTail = Promise.resolve();

type LocalActivityStore = Record<string, TxHistoryRecord[]>;

export interface SubmittedActivityTx extends Pick<SendOutcome, "txHash" | "admission" | "finalized" | "executionFailed"> {
  sender: string;
  contract: string;
  function: string;
  kwargs: Record<string, unknown>;
  message?: unknown;
}

export function activityNetworkKey(state: {
  activeNetworkId?: string;
  rpcUrl: string;
  publicKey?: string;
}): string {
  return `${state.activeNetworkId ?? state.rpcUrl}|${state.rpcUrl}|${state.publicKey ?? ""}`;
}

function sanitizeActivityValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeActivityValue);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, sanitizeActivityValue(entry)])
    );
  }
  return value;
}

function normalizeTx(value: unknown): TxHistoryRecord | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const tx = value as Partial<TxHistoryRecord>;
  if (
    typeof tx.tx_hash !== "string" ||
    typeof tx.sender !== "string" ||
    typeof tx.contract !== "string" ||
    typeof tx.function !== "string"
  ) {
    return null;
  }
  return tx as TxHistoryRecord;
}

async function loadStore(): Promise<LocalActivityStore> {
  const raw = await AsyncStorage.getItem(LOCAL_ACTIVITY_KEY);
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [
        key,
        Array.isArray(value) ? value.flatMap((entry) => normalizeTx(entry) ?? []) : []
      ])
    );
  } catch {
    return {};
  }
}

async function saveStore(store: LocalActivityStore): Promise<void> {
  await AsyncStorage.setItem(LOCAL_ACTIVITY_KEY, JSON.stringify(store));
}

function localActivityStatus(input: SubmittedActivityTx): TxHistoryRecord["local_status"] {
  if (input.finalized) return "finalized";
  return input.admission === "unknown" ? "pending" : input.admission;
}

const LOCAL_ACTIVITY_ORDER = ["pending", "rejected", "accepted", "finalized"] as const;

function localActivityRank(tx: TxHistoryRecord): number {
  return LOCAL_ACTIVITY_ORDER.indexOf(tx.local_status ?? "pending");
}

export function makeLocalActivityTx(input: SubmittedActivityTx): TxHistoryRecord | null {
  const txHash = input.txHash?.trim();
  if (!txHash) {
    return null;
  }
  const kwargs = sanitizeActivityValue(input.kwargs) as Record<string, unknown>;
  return {
    tx_hash: txHash,
    sender: input.sender,
    contract: input.contract,
    function: input.function,
    success: !input.executionFailed && (input.finalized || input.admission === "accepted"),
    created_at: new Date().toISOString(),
    payload: {
      sender: input.sender,
      contract: input.contract,
      function: input.function,
      kwargs
    },
    result: input.message ? { message: sanitizeActivityValue(input.message) } : undefined,
    local: true,
    local_status: localActivityStatus(input)
  };
}

export async function loadLocalActivityTxs(networkKey: string): Promise<TxHistoryRecord[]> {
  const store = await loadStore();
  return store[networkKey] ?? [];
}

export function saveLocalActivityTx(
  networkKey: string,
  tx: TxHistoryRecord
): Promise<void> {
  return updateLocalActivityTx(networkKey, tx.tx_hash, () => tx);
}

export function finalizeLocalActivityTx(
  networkKey: string,
  txHash: string,
  success: boolean
): Promise<void> {
  return updateLocalActivityTx(networkKey, txHash, previous => {
    if (!previous || previous.local_status === "finalized") return undefined;
    return { ...previous, local_status: "finalized", success };
  });
}

function updateLocalActivityTx(
  networkKey: string,
  txHash: string,
  update: (previous: TxHistoryRecord | undefined) => TxHistoryRecord | undefined
): Promise<void> {
  const write = activityWriteTail.then(async () => {
    const store = await loadStore();
    const current = store[networkKey] ?? [];
    const hash = normalizedActivityTxHash(txHash);
    const matches = (item: TxHistoryRecord) => normalizedActivityTxHash(item.tx_hash) === hash;
    const previous = current.find(matches);
    const tx = update(previous);
    if (!tx || (previous && localActivityRank(previous) > localActivityRank(tx))) return;
    store[networkKey] = [
      { ...tx, created_at: previous?.created_at ?? tx.created_at },
      ...current.filter((item) => !matches(item))
    ].slice(0, MAX_LOCAL_ACTIVITY_PER_NETWORK);
    await saveStore(store);
  });
  activityWriteTail = write.catch(() => undefined);
  return write;
}

function txTime(tx: TxHistoryRecord): number {
  const raw = tx.created_at ?? tx.block_time;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 1e15) {
      return Math.floor(raw / 1_000_000);
    }
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string") {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function mergeActivityTxs(
  indexedTxs: TxHistoryRecord[],
  localTxs: TxHistoryRecord[]
): TxHistoryRecord[] {
  const indexedHashes = new Set(
    indexedTxs.map((tx) => normalizedActivityTxHash(tx.tx_hash))
  );
  const localByHash = new Map<string, TxHistoryRecord>();
  for (const tx of localTxs) {
    const txHash = normalizedActivityTxHash(tx.tx_hash);
    if (indexedHashes.has(txHash)) continue;
    const previous = localByHash.get(txHash);
    if (!previous || localActivityRank(tx) > localActivityRank(previous)) {
      localByHash.set(txHash, tx);
    }
  }
  return [
    ...localByHash.values(),
    ...indexedTxs
  ].sort((left, right) => txTime(right) - txTime(left));
}

export function normalizedActivityTxHash(hash: string): string {
  return hash.trim().toUpperCase();
}

export function findActivityTx(txs: TxHistoryRecord[], hash: string): TxHistoryRecord | undefined {
  const expectedHash = normalizedActivityTxHash(hash);
  return txs.find(
    (tx) => normalizedActivityTxHash(tx.tx_hash) === expectedHash
  );
}

export function reconcileActivityTx(
  current: TxHistoryRecord | null,
  txs: TxHistoryRecord[]
): TxHistoryRecord | null {
  if (!current?.local) return current;
  const updated = findActivityTx(txs, current.tx_hash);
  if (!updated) return current;
  if (updated.local && localActivityRank(updated) <= localActivityRank(current)) return current;
  return updated;
}
