import React from "react";
import { Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { DEFAULT_PREFERENCES, loadPreferences } from "../../lib/preferences";
import { NetworkBadge } from "../NetworkBadge";
import { Toast } from "../Toast";

const mockUseWallet = jest.fn();
jest.mock("../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(async () => null) }));

describe("the network badge", () => {
  const getChainId = jest.fn();
  const showToast = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseWallet.mockReturnValue({
      state: { activeNetworkName: "Local node" }, rpc: { getChainId }, showToast,
      refresh: async () => undefined, refreshBalances: async () => undefined
    });
  });

  it("says what a new check found, not what the last one did", async () => {
    getChainId.mockRejectedValueOnce(new Error("refused"));
    const screen = await render(<NetworkBadge />);
    await screen.findByLabelText("Local node, offline. Refresh");
    getChainId.mockResolvedValueOnce("xian-local-1");
    await fireEvent.press(screen.getByText("Local node"));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("Connected.", "success"));
    expect(screen.getByLabelText("Local node, online. Refresh")).toBeTruthy();
    await screen.unmount();
  });
});

describe("a toast", () => {
  it("leaves by itself, or when pressed, and opens its link", async () => {
    jest.useFakeTimers();
    try {
      const onDismiss = jest.fn();
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
      const screen = await render(
        <Toast message="Sent" detail="ABCD" tone="success" action={{ label: "View", url: "https://explorer.example/tx" }} onDismiss={onDismiss} />
      );
      expect(screen.getByText("ABCD")).toBeTruthy();
      await fireEvent.press(screen.getByText("View"));
      expect(open).toHaveBeenCalledWith("https://explorer.example/tx");
      await act(async () => { await jest.advanceTimersByTimeAsync(5900); });
      expect(onDismiss).not.toHaveBeenCalled();
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
      expect(onDismiss).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByText("Sent"));
      expect(onDismiss).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

it("fills what older saved preferences lack, and survives broken ones", async () => {
  const getItem = jest.mocked(AsyncStorage.getItem);
  expect(await loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  getItem.mockResolvedValueOnce('{"hideQuickActionLabels":true}');
  expect(await loadPreferences()).toEqual({ ...DEFAULT_PREFERENCES, hideQuickActionLabels: true });
  getItem.mockResolvedValueOnce("{broken");
  expect(await loadPreferences()).toEqual(DEFAULT_PREFERENCES);
});
