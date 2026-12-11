import { describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  activityHasTx,
  loadLocalActivityTxs,
  makeLocalActivityTx,
  mergeActivityTxs,
  saveLocalActivityTx,
} from "../local-activity";
import type { TxHistoryRecord } from "../rpc-client";
import { classifyTx, txHistoryKwargs } from "../tx-classify";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

function mockActivityStorage() {
  let json: string | null = null;
  jest.mocked(AsyncStorage.getItem).mockImplementation(async () => json);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (_key, value) => {
    json = value;
  });
}

describe("local activity fallback", () => {
  it("builds a JSON-safe local transaction row", () => {
    const tx = makeLocalActivityTx({
      txHash: "TX-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      kwargs: {
        to: "receiver",
        amount: 9007199254740993n,
      },
      admission: "accepted",
      finalized: false,
    });

    expect(tx).toEqual(
      expect.objectContaining({
        tx_hash: "TX-1",
        sender: "sender",
        contract: "currency",
        function: "transfer",
        success: true,
        local: true,
        local_status: "accepted",
      })
    );
    expect(tx ? txHistoryKwargs(tx).amount : null).toBe("9007199254740993");
  });

  it("records a transaction whose execution failed as failed, with its reason", () => {
    const tx = makeLocalActivityTx({
      txHash: "TX-F",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      kwargs: {},
      admission: "accepted",
      finalized: true,
      executionFailed: true,
      message: "AssertionError('Not enough coins to send.')",
    });

    expect(tx).toEqual(
      expect.objectContaining({
        success: false,
        result: { message: "AssertionError('Not enough coins to send.')" },
      })
    );
  });

  it("shows unindexed local rows but lets indexed rows replace them", () => {
    const localTx: TxHistoryRecord = {
      tx_hash: "tx-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      success: true,
      created_at: "2026-05-07T00:00:00.000Z",
      local: true,
      local_status: "accepted",
    };
    const indexedTx: TxHistoryRecord = {
      ...localTx,
      block_height: 10,
      created_at: "2026-05-07T00:00:05.000Z",
      local: undefined,
      local_status: undefined,
    };

    expect(mergeActivityTxs([], [localTx])).toEqual([localTx]);
    expect(mergeActivityTxs([indexedTx], [localTx])).toEqual([indexedTx]);
    expect(activityHasTx([indexedTx], "tx-1")).toBe(true);
  });

  it("ignores local activity records without canonical tx_hash", async () => {
    const getItem = AsyncStorage.getItem as jest.MockedFunction<
      typeof AsyncStorage.getItem
    >;
    getItem.mockResolvedValueOnce(
      JSON.stringify({
        network: [
          {
            hash: "LEGACY-1",
            sender: "sender",
            contract: "currency",
            function: "transfer",
            success: true,
            local: true
          }
        ]
      })
    );

    await expect(loadLocalActivityTxs("network")).resolves.toEqual([]);
  });

  it("retains both rows when two submissions are saved concurrently", async () => {
    mockActivityStorage();
    const first: TxHistoryRecord = {
      tx_hash: "TX-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      success: true,
    };
    const second = { ...first, tx_hash: "TX-2" };

    await Promise.all([
      saveLocalActivityTx("network", first),
      saveLocalActivityTx("network", second),
    ]);

    await expect(loadLocalActivityTxs("network")).resolves.toEqual([second, first]);
  });

  it("keeps a failed committed receipt when a later submission reports only admission", async () => {
    mockActivityStorage();
    const receipt: TxHistoryRecord = {
      tx_hash: "TX-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      success: false,
      created_at: "2026-12-10T00:00:01.000Z",
      local_status: "finalized",
      result: { message: "Out of chi." }
    };
    const admitted: TxHistoryRecord = {
      ...receipt, tx_hash: "tx-1", success: true, created_at: "2026-12-10T00:00:00.000Z",
      local_status: "accepted", result: undefined
    };

    await saveLocalActivityTx("network", admitted);
    await saveLocalActivityTx("network", receipt);
    await saveLocalActivityTx("network", admitted);

    await expect(loadLocalActivityTxs("network")).resolves.toEqual([{ ...receipt, created_at: admitted.created_at }]);
    expect(mergeActivityTxs([], [admitted, receipt])).toEqual([receipt]);
  });

  it("keeps the newest local details when observations report the same status", async () => {
    mockActivityStorage();
    const previous: TxHistoryRecord = {
      tx_hash: "TX-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      success: false,
      local_status: "finalized",
    };
    const latest = { ...previous, result: { message: "Out of chi." } };

    await saveLocalActivityTx("network", previous);
    expect(mergeActivityTxs([], [latest, previous])).toEqual([latest]);

    await saveLocalActivityTx("network", latest);
    await expect(loadLocalActivityTxs("network")).resolves.toEqual([latest]);
  });

  it("can save activity again after a storage write fails", async () => {
    let json: string | null = null;
    jest.mocked(AsyncStorage.getItem).mockImplementation(async () => json);
    jest.mocked(AsyncStorage.setItem)
      .mockRejectedValueOnce(new Error("device is full"))
      .mockImplementation(async (_key, value) => {
        json = value;
      });
    const tx: TxHistoryRecord = {
      tx_hash: "TX-1",
      sender: "sender",
      contract: "currency",
      function: "transfer",
      success: true,
    };

    await expect(saveLocalActivityTx("network", tx)).rejects.toThrow("device is full");
    await saveLocalActivityTx("network", tx);

    await expect(loadLocalActivityTxs("network")).resolves.toEqual([tx]);
  });

  it("classifies canonical BDS string payloads", () => {
    const indexedTx: TxHistoryRecord = {
      tx_hash: "TX-2",
      sender: "sender",
      contract: "con_dex",
      function: "swapExactTokensForTokens",
      success: true,
      payload: JSON.stringify({
        kwargs: { src: "currency", amountIn: { __fixed__: "100000" } }
      })
    };

    expect(classifyTx(indexedTx)).toMatchObject({ category: "buy", label: "Buy" });
  });
});
