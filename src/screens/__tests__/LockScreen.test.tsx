import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockUseWallet = jest.fn() as jest.Mock;
const mockGetBiometricStatus = jest.fn() as jest.Mock;

const mockEndSessions = jest.fn(async () => undefined);
jest.mock("../../lib/walletconnect", () => ({ endOrphanedSessions: () => mockEndSessions() }));
jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => mockUseWallet(),
}));

jest.mock("../../lib/biometrics", () => ({
  getBiometricStatus: () => mockGetBiometricStatus(),
}));

jest.mock("../../lib/haptics", () => ({
  successTap: jest.fn(),
  errorTap: jest.fn(),
}));

import { LockScreen } from "../LockScreen";

describe("LockScreen", () => {
  const mockRefresh = jest.fn(async () => undefined) as jest.Mock;
  const mockUnlock = jest.fn() as jest.Mock;
  const mockUnlockWithBiometrics = jest.fn() as jest.Mock;
  const mockIsBiometricUnlockEnabled = jest.fn() as jest.Mock;
  const mockRemoveWallet = jest.fn() as jest.Mock;
  const mockLockedByHand = jest.fn(() => false);
  let listeners: Array<() => void> = [];
  const app = (status: AppStateStatus) => act(async () => {
    AppState.currentState = status;
    listeners.forEach((listener) => listener());
  });

  beforeEach(() => {
    jest.clearAllMocks();
    listeners = [];
    AppState.currentState = "active";
    jest.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
      listeners.push(listener as () => void);
      return { remove: () => { listeners = listeners.filter((entry) => entry !== listener); } } as never;
    });
    mockLockedByHand.mockReturnValue(false);
    mockGetBiometricStatus.mockImplementation(async () => ({
      available: true,
      enrolled: true,
      label: "Fingerprint",
    }));
    mockIsBiometricUnlockEnabled.mockImplementation(async () => true);
    mockUnlock.mockImplementation(async () => undefined);
    mockUnlockWithBiometrics.mockImplementation(async () => undefined);
    mockRemoveWallet.mockImplementation(async () => undefined);
    mockUseWallet.mockReturnValue({
      state: {},
      refresh: mockRefresh,
      controller: {
        unlock: mockUnlock,
        unlockWithBiometrics: mockUnlockWithBiometrics,
        isBiometricUnlockEnabled: mockIsBiometricUnlockEnabled,
        removeWallet: mockRemoveWallet,
        lockedByHand: mockLockedByHand,
      },
    });
  });

  it("auto-starts fingerprint unlock while biometric unlock is enabled", async () => {
    const screen = await render(<LockScreen />);

    await waitFor(() => expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1));

    expect(screen.queryByPlaceholderText("Password")).toBeNull();
    expect(screen.queryByText("Unlock")).toBeNull();
    expect(screen.queryByText("Unlock with Fingerprint")).toBeNull();
    expect(mockUnlock).not.toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalled();
  });

  // Android shows no prompt for an app that is not in front, and never says so.
  it("asks for the fingerprint only once the wallet is in front", async () => {
    AppState.currentState = "background";
    const screen = await render(<LockScreen />);
    await screen.findByText("Confirm Fingerprint to unlock.");
    expect(mockUnlockWithBiometrics).not.toHaveBeenCalled();

    await app("active");
    expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1);
  });

  // On iOS the prompt itself takes the app out of the front for a moment.
  it("does not ask again because the prompt came and went", async () => {
    mockUnlockWithBiometrics.mockImplementation(() => new Promise(() => undefined));
    await render(<LockScreen />);
    await waitFor(() => expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1));
    await app("inactive");
    await app("active");
    expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1);
  });

  it("opens with the password when the fingerprint prompt never answers", async () => {
    mockUnlockWithBiometrics.mockImplementation(() => new Promise(() => undefined));
    const screen = await render(<LockScreen />);
    await fireEvent.press(await screen.findByText("Use password"));
    expect(screen.queryByText("Use password")).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText("Password"), "test password");
    await fireEvent.press(screen.getByText("Unlock"));
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith("test password"));
  });

  it("removes the wallet and its connections for who forgot the password", async () => {
    mockIsBiometricUnlockEnabled.mockImplementation(async () => false);
    const screen = await render(<LockScreen />);
    await fireEvent.press(await screen.findByText("Forgot your password?"));
    expect(mockRemoveWallet).not.toHaveBeenCalled();
    mockRefresh.mockClear();
    await fireEvent.press(screen.getByText("Remove"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockRemoveWallet).toHaveBeenCalledTimes(1);
    expect(mockEndSessions).toHaveBeenCalledTimes(1);
  });

  // Whoever locks the wallet still looks at the phone: a face would open it again at once.
  it("waits for a tap after a lock by hand", async () => {
    mockLockedByHand.mockReturnValue(true);
    const screen = await render(<LockScreen />);
    const unlock = await screen.findByText("Unlock with Fingerprint");
    expect(screen.getByText("The wallet is locked.")).toBeTruthy();
    expect(mockUnlockWithBiometrics).not.toHaveBeenCalled();
    await fireEvent.press(unlock);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1);
  });

  it("reveals password unlock after five consecutive fingerprint failures", async () => {
    mockUnlockWithBiometrics.mockImplementation(async () => {
      throw new Error("biometric failed");
    });

    const screen = await render(<LockScreen />);
    await waitFor(() => expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(1));

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      await waitFor(() => expect(screen.getByText("Try Fingerprint again")).toBeTruthy());
      await fireEvent.press(screen.getByText("Try Fingerprint again"));
      await waitFor(() => expect(mockUnlockWithBiometrics).toHaveBeenCalledTimes(attempt));
    }

    await waitFor(() =>
      expect(screen.getByText("Fingerprint unlock failed 5 times. Enter your password to unlock.")).toBeTruthy()
    );
    expect(screen.queryByText("Try Fingerprint again")).toBeNull();

    await fireEvent.changeText(screen.getByPlaceholderText("Password"), "secret123");
    await fireEvent.press(screen.getByText("Unlock"));

    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith("secret123"));
  });

  it("shows password unlock when biometric unlock is not enabled", async () => {
    mockIsBiometricUnlockEnabled.mockImplementation(async () => false);

    const screen = await render(<LockScreen />);

    await waitFor(() => expect(screen.getByPlaceholderText("Password")).toBeTruthy());
    expect(screen.getByText("Unlock")).toBeTruthy();
    expect(screen.queryByText("Unlock with Fingerprint")).toBeNull();
  });
});
