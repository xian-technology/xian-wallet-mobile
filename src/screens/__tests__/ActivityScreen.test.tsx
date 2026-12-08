import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { describe, expect, it, jest } from "@jest/globals";
import { activityNetworkKey, makeLocalActivityTx } from "../../lib/local-activity";
import type { TxHistoryRecord } from "../../lib/rpc-client";
import { ActivityScreen } from "../ActivityScreen";

const mockUseWallet = jest.fn();

jest.mock("../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
}));
jest.mock("@react-navigation/native", () => ({ useFocusEffect: jest.fn() }));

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

describe("ActivityScreen network changes", () => {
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

    expect(screen.getByText("Pending")).toBeTruthy();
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
