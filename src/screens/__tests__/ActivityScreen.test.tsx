import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { activityNetworkKey, makeLocalActivityTx } from "../../lib/local-activity";
import type { TxHistoryRecord } from "../../lib/rpc-client";
import { ActivityScreen } from "../ActivityScreen";

const mockUseWallet = jest.fn();

jest.mock("../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
}));
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual<object>("@react-navigation/native"),
  useFocusEffect: jest.fn(),
}));

const firstNetwork = { publicKey: "sender", rpcUrl: "http://first", activeNetworkId: "first" };
const secondNetwork = { ...firstNetwork, rpcUrl: "http://second", activeNetworkId: "second" };
const firstNetworkTx: TxHistoryRecord = {
  tx_hash: "TX-1",
  sender: "sender",
  contract: "con_first",
  function: "record",
  success: true,
};
const secondNetworkTx = { ...firstNetworkTx, tx_hash: "TX-2", contract: "con_second" };

function pendingTransfer() {
  return makeLocalActivityTx({
    txHash: "TX-1",
    sender: "sender",
    contract: "currency",
    function: "transfer",
    kwargs: { to: "alice", amount: 1 },
    admission: "unknown",
    finalized: false,
  });
}

const IN_LIST_AND_DETAIL = 2;

describe("ActivityScreen", () => {
  it.each(["empty", "unavailable"])(
    "updates an open pending payment after indexed history was initially %s",
    async (initial) => {
      jest.useFakeTimers();
      try {
        const localTx = pendingTransfer();
        let indexed = false;
        const getTransactionHistory = jest.fn(async () => {
          if (indexed) {
            return [{
              ...firstNetworkTx,
              contract: "currency",
              function: "transfer",
              tx_hash: "tx-1",
              block_height: 42,
              success: false,
            }];
          }
          if (initial === "unavailable") throw new Error("Offline");
          return [];
        });
        mockUseWallet.mockReturnValue({
          state: firstNetwork,
          rpc: { getTransactionHistory },
          activityRefreshRequest: { networkKey: activityNetworkKey(firstNetwork), localTx },
        });
        const screen = await render(<ActivityScreen />);
        await fireEvent.press(await screen.findByText(/Pending/));
        expect(screen.getAllByText("Pending")).toHaveLength(IN_LIST_AND_DETAIL);

        indexed = true;
        await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
        expect(screen.queryByText("Pending")).toBeNull();
        expect(screen.getAllByText("Failed")).toHaveLength(IN_LIST_AND_DETAIL);
        expect(screen.getByText("42")).toBeTruthy();

        getTransactionHistory.mockClear();
        await act(async () => { await jest.advanceTimersByTimeAsync(20000); });
        expect(getTransactionHistory).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it("updates an open pending payment when receipt recovery finishes without history", async () => {
    const localTx = pendingTransfer();
    const networkKey = activityNetworkKey(firstNetwork);
    const rpc = { getTransactionHistory: async () => { throw new Error("Offline"); } };
    const storage = jest.mocked(AsyncStorage.getItem);
    storage.mockResolvedValue(JSON.stringify({ [networkKey]: [localTx] }));
    try {
      mockUseWallet.mockReturnValue({
        state: firstNetwork,
        rpc,
        activityRefreshRequest: { networkKey, localTx },
      });
      const screen = await render(<ActivityScreen />);
      await fireEvent.press(await screen.findByText(/Pending/));

      const recovered = { ...localTx, local_status: "finalized", success: true };
      storage.mockResolvedValue(JSON.stringify({ [networkKey]: [recovered] }));
      mockUseWallet.mockReturnValue({
        state: firstNetwork,
        rpc,
        activityRefreshRequest: { networkKey },
      });
      await screen.rerender(<ActivityScreen />);
      expect(await screen.findByText("Finalized")).toBeTruthy();
      expect(screen.queryByText("Pending")).toBeNull();
    } finally {
      storage.mockResolvedValue(null);
    }
  });

  it("shows a broadcast awaiting admission as pending in both activity views", async () => {
    const tx = makeLocalActivityTx({
      txHash: "TX-1",
      sender: "sender",
      contract: "con_first",
      function: "record",
      kwargs: {},
      admission: "unknown",
      finalized: false,
    });
    mockUseWallet.mockReturnValue({
      state: firstNetwork,
      rpc: { getTransactionHistory: async () => [] },
      activityRefreshRequest: {
        networkKey: activityNetworkKey(firstNetwork),
        localTx: tx,
      },
    });
    const screen = await render(<ActivityScreen />);

    await waitFor(() => expect(screen.getByText(/Pending/)).toBeTruthy());
    await fireEvent.press(screen.getByText("con_first.record"));

    expect(screen.getAllByText("Pending")).toHaveLength(IN_LIST_AND_DETAIL);
    expect(screen.queryByText(/Failed/)).toBeNull();
  });

  it("shows a local submission only on its original network", async () => {
    const activityRefreshRequest = {
      networkKey: activityNetworkKey(firstNetwork),
      localTx: firstNetworkTx,
    };
    mockUseWallet.mockReturnValue({
      state: firstNetwork,
      rpc: { getTransactionHistory: async () => [] },
      activityRefreshRequest,
    });
    const screen = await render(<ActivityScreen />);
    await waitFor(() => expect(screen.getByText("con_first.record")).toBeTruthy());

    mockUseWallet.mockReturnValue({
      state: secondNetwork,
      rpc: { getTransactionHistory: async () => [secondNetworkTx] },
      activityRefreshRequest,
    });
    await screen.rerender(<ActivityScreen />);

    await waitFor(() => expect(screen.getByText("con_second.record")).toBeTruthy());
    expect(screen.queryByText("con_first.record")).toBeNull();
  });

  it("ignores history fetched for the previous network", async () => {
    let resolveHistory!: (txs: TxHistoryRecord[]) => void;
    const oldHistory = new Promise<TxHistoryRecord[]>((resolve) => {
      resolveHistory = resolve;
    });
    const getOldHistory = jest.fn(() => oldHistory);
    mockUseWallet.mockReturnValue({
      state: firstNetwork,
      rpc: { getTransactionHistory: getOldHistory },
      activityRefreshRequest: null,
    });
    const screen = await render(<ActivityScreen />);
    await waitFor(() => expect(getOldHistory).toHaveBeenCalled());

    mockUseWallet.mockReturnValue({
      state: secondNetwork,
      rpc: { getTransactionHistory: async () => [secondNetworkTx] },
      activityRefreshRequest: null,
    });
    await screen.rerender(<ActivityScreen />);
    await waitFor(() => expect(screen.getByText("con_second.record")).toBeTruthy());
    await act(async () => resolveHistory([firstNetworkTx]));

    expect(screen.getByText("con_second.record")).toBeTruthy();
    expect(screen.queryByText("con_first.record")).toBeNull();
  });
});
