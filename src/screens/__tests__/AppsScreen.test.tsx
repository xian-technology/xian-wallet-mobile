import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockUseWallet = jest.fn() as jest.Mock;
const mockPairWalletConnectUri = jest.fn() as jest.Mock;
const mockDisconnect = jest.fn() as jest.Mock;
const mockGetWalletConnectState = jest.fn() as jest.Mock;
const mockUseCameraPermissions = jest.fn() as jest.Mock;

jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => mockUseWallet(),
}));

jest.mock("../../lib/storage", () => ({
  removeTrustedDappPolicy: jest.fn(async () => undefined),
}));

jest.mock("expo-camera", () => {
  const React = require("react");
  return {
    CameraView: ({ children, ...props }: Record<string, unknown>) =>
      React.createElement("CameraView", props, children),
    useCameraPermissions: () => mockUseCameraPermissions(),
  };
});

jest.mock("../../lib/walletconnect", () => ({
  disconnectWalletConnectSession: (topic: string) => mockDisconnect(topic),
  extractWalletConnectUri: (value: string) => value.trim().startsWith("wc:") ? value.trim() : null,
  getWalletConnectState: () => mockGetWalletConnectState(),
  initializeWalletConnect: jest.fn(async () => undefined),
  pairWalletConnectUri: (uri: string) => mockPairWalletConnectUri(uri),
  subscribeWalletConnect: jest.fn(() => () => undefined),
}));

import { AppsScreen } from "../AppsScreen";

describe("AppsScreen", () => {
  const mockRefresh = jest.fn(async () => undefined) as jest.Mock;
  const mockShowToast = jest.fn() as jest.Mock;
  const mockRequestCameraPermission = jest.fn() as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true,
      sessions: [],
      proposals: [],
      requests: [],
    }));
    mockRequestCameraPermission.mockImplementation(async () => ({ granted: true }));
    mockUseCameraPermissions.mockReturnValue([
      { granted: true },
      mockRequestCameraPermission,
    ]);
    mockPairWalletConnectUri.mockImplementation(async () => undefined);
    mockUseWallet.mockReturnValue({
      state: {
        trustedDappPolicies: [],
      },
      refresh: mockRefresh,
      showToast: mockShowToast,
    });
  });

  it("prioritizes QR scanning and hides manual URI entry until requested", async () => {
    const screen = await render(<AppsScreen />);

    await waitFor(() => expect(screen.getByText("Scan QR")).toBeTruthy());
    expect(screen.getByText("Paste WalletConnect URI")).toBeTruthy();
    expect(screen.queryByPlaceholderText("wc:...")).toBeNull();

    await fireEvent.press(screen.getByText("Paste WalletConnect URI"));

    expect(screen.getByPlaceholderText("wc:...")).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText("wc:..."), "wc:test-topic@2");
    await fireEvent.press(screen.getByText("Pair"));

    await waitFor(() => expect(mockPairWalletConnectUri).toHaveBeenCalledWith("wc:test-topic@2"));
    // Done: the entry closes by itself.
    await waitFor(() => expect(screen.queryByPlaceholderText("wc:...")).toBeNull());
  });

  it("closes the URI entry on Cancel and forgets what was in it", async () => {
    const screen = await render(<AppsScreen />);
    await fireEvent.press(screen.getByText("Paste WalletConnect URI"));
    await fireEvent.changeText(screen.getByPlaceholderText("wc:..."), "wc:old-topic@2");
    await fireEvent.press(screen.getByText("Cancel"));
    expect(screen.queryByPlaceholderText("wc:...")).toBeNull();
    expect(mockPairWalletConnectUri).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Paste WalletConnect URI"));
    expect(screen.getByPlaceholderText("wc:...").props.value).toBe("");
  });

  it("keeps the URI for another try when pairing fails", async () => {
    mockPairWalletConnectUri.mockImplementation(async () => { throw new Error("The code has expired."); });
    const screen = await render(<AppsScreen />);
    await fireEvent.press(screen.getByText("Paste WalletConnect URI"));
    await fireEvent.changeText(screen.getByPlaceholderText("wc:..."), "wc:old-topic@2");
    await fireEvent.press(screen.getByText("Pair"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("The code has expired.", "danger"));
    expect(screen.getByPlaceholderText("wc:...").props.value).toBe("wc:old-topic@2");
  });

  it("lists connected apps and disconnects one after a yes", async () => {
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true, proposals: [], requests: [],
      sessions: [{ topic: "topic-1", name: "SnakX", url: "https://dex.example" }],
    }));
    const screen = await render(<AppsScreen />);
    expect(screen.getByText("https://dex.example")).toBeTruthy();
    expect(screen.getByText("S")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Disconnect SnakX"));
    expect(mockDisconnect).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Disconnect"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("App disconnected.", "success"));
    expect(mockDisconnect).toHaveBeenCalledWith("topic-1");
  });

  it("shows the icon a site sent, and its letter until then", async () => {
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true, proposals: [], requests: [],
      sessions: [{ topic: "a", name: "Xian DAO", url: "https://dao.example", icon: "https://dao.example/icon.png", accounts: [], chains: [] }],
    }));
    const screen = await render(<AppsScreen />);
    expect(screen.getByText("X")).toBeTruthy();
    expect(screen.getByTestId("logo-image", { includeHiddenElements: true }).props.source).toEqual({ uri: "https://dao.example/icon.png" });
  });

  it("tells two connections of one site apart", async () => {
    const at = (hour: number) => new Date(new Date().setHours(hour, 5, 0, 0)).getTime();
    const time = (hour: number) => new Date(at(hour)).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const url = "https://dex.example";
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true, proposals: [], requests: [],
      sessions: [
        { topic: "topic-1", name: "SnakX", url, connectedAt: at(1) },
        { topic: "topic-2", name: "SnakX", url, connectedAt: at(2) },
      ],
    }));
    const screen = await render(<AppsScreen />);
    // The time stands on the second line.
    expect(screen.getByText(`${url}\nConnected: Today, ${time(1)}`).props.numberOfLines).toBe(2);
    expect(screen.getByText(`${url}\nConnected: Today, ${time(2)}`)).toBeTruthy();
  });

  it("tells whose rule approves what, and for how long", async () => {
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true, proposals: [], requests: [], sessions: [{ topic: "topic-1", name: "SnakX" }],
    }));
    mockUseWallet.mockReturnValue({
      state: {
        trustedDappPolicies: [
          { id: "a", origin: "wc:topic-1", chainId: "xian-1", contract: "currency", function: "transfer", argumentScope: "any" },
          { id: "b", origin: "wc:0123456789abcdef", chainId: "xian-1", label: "Old rule", argumentScope: "exact", expiresAt: 1, lastUsedAt: 1 },
        ],
      },
      refresh: mockRefresh, showToast: mockShowToast,
    });
    const screen = await render(<AppsScreen />);
    const then = new Date(1).toLocaleString();
    expect(screen.getByText("SnakX on xian-1\nAny arguments\nNo expiry")).toBeTruthy();
    expect(screen.getByText(`01234567…cdef on xian-1\nThese exact arguments\nUntil ${then}\nLast used ${then}`)).toBeTruthy();
    await fireEvent.press(screen.getAllByText("Revoke")[0]);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Auto-approval rule revoked.", "success"));
  });

  it("says so when the build cannot connect to apps", async () => {
    mockGetWalletConnectState.mockImplementation(() => ({ configured: false, proposals: [], requests: [], sessions: [] }));
    const screen = await render(<AppsScreen />);
    expect(screen.getByText(/This build cannot connect to apps/)).toBeTruthy();
    expect(screen.queryByText("Scan QR")).toBeNull();
  });
});
