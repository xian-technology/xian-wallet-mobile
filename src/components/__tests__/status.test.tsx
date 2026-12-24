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

it.each([
  ["ready", "online", "Connected.", "success"],
  ["unreachable", "offline", "Node unreachable.", "warning"],
  ["mismatch", "wrong chain", "This node runs a different chain.", "warning"]
])("the network badge says what a new check found (%s)", async (found, spoken, message, tone) => {
  const showToast = jest.fn();
  const context = {
    state: { activeNetworkName: "Local node" }, networkStatus: "checking", showToast,
    checkNetwork: async () => { context.networkStatus = found; return found; },
    refresh: async () => undefined, refreshBalances: async () => undefined
  };
  mockUseWallet.mockImplementation(() => context);
  const screen = await render(<NetworkBadge />);
  await fireEvent.press(screen.getByLabelText("Local node, checking. Refresh"));
  await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(message, tone));
  await screen.rerender(<NetworkBadge />);
  expect(screen.getByLabelText(`Local node, ${spoken}. Refresh`)).toBeTruthy();
});

describe("a toast", () => {
  it.each([["success", 3_000], ["danger", 6_000]] as const)("stays long enough to be read (%s)", async (tone, time) => {
    jest.useFakeTimers();
    try {
      const onDismiss = jest.fn();
      await render(<Toast message="Transaction failed." detail="A longer reason" tone={tone} onDismiss={onDismiss} />);
      await act(async () => { await jest.advanceTimersByTimeAsync(time - 100); });
      expect(onDismiss).not.toHaveBeenCalled();
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
      expect(onDismiss).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves by itself, or when pressed", async () => {
    jest.useFakeTimers();
    try {
      const onDismiss = jest.fn();
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
      const screen = await render(<Toast message="Copied" tone="success" onDismiss={onDismiss} />);
      await fireEvent.press(screen.getByText("Copied"));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(open).not.toHaveBeenCalled();
      expect(screen.queryByRole("link")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(["Sent", "ABCD", "View"])("with a link opens it wherever it is pressed (%s), and leaves", async (part) => {
    jest.useFakeTimers();
    try {
      const onDismiss = jest.fn();
      const open = jest.spyOn(Linking, "openURL").mockClear().mockResolvedValue(true);
      const screen = await render(
        <Toast message="Sent" detail="ABCD" tone="success" action={{ label: "View", url: "https://explorer.example/tx" }} onDismiss={onDismiss} />
      );
      await act(async () => { await jest.advanceTimersByTimeAsync(5900); });
      expect(onDismiss).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByText(part));
      expect(open.mock.calls).toEqual([["https://explorer.example/tx"]]);
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole("link")).toHaveLength(1);
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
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
