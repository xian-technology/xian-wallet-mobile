import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockUseWallet = jest.fn() as jest.Mock;
const mockLoadUnlockedWalletMaterial = jest.fn() as jest.Mock;

jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => mockUseWallet()
}));

jest.mock("../../lib/wallet-controller", () => ({
  loadUnlockedWalletMaterial: () => mockLoadUnlockedWalletMaterial()
}));

jest.mock("../../lib/haptics", () => ({
  lightTap: jest.fn(),
  successTap: jest.fn(),
  errorTap: jest.fn()
}));

import { SendScreen } from "../SendScreen";

describe("SendScreen", () => {
  const mockEstimateChi = jest.fn() as jest.Mock;
  const mockSendTransaction = jest.fn() as jest.Mock;
  const mockLookupAccount = jest.fn() as jest.Mock;
  const mockRefreshBalances = jest.fn(async () => undefined) as jest.Mock;
  const mockShowToast = jest.fn() as jest.Mock;
  const mockNotifyActivityChanged = jest.fn() as jest.Mock;

  /** Lets the lookup of the recipient finish while the press itself goes on. */
  const recipientFound = async () => { for (let turn = 0; turn < 10; turn++) await Promise.resolve(); };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockLookupAccount.mockImplementation(async (text) =>
      /^[0-9a-f]{64}$/.test(text as string) ? { account: text, name: null, image: null } : null);
    mockUseWallet.mockReturnValue({
      state: {
        publicKey: "sender",
        rpcUrl: "http://127.0.0.1:26657",
        activeNetworkId: "local",
        networkPresets: [{ id: "local", chainId: "local-chain" }, { id: "other", chainId: "other-chain" }],
        watchedAssets: [{ contract: "currency", name: "Xian", symbol: "XIAN" }],
        assetBalances: { currency: "9007199254741993" },
        contacts: [],
        dashboardUrl: "http://127.0.0.1:8080"
      },
      rpc: {
        getChiRate: jest.fn(async () => 20),
        lookupAccount: mockLookupAccount,
        estimateChi: mockEstimateChi,
        sendTransaction: mockSendTransaction
      },
      refreshBalances: mockRefreshBalances,
      showToast: mockShowToast,
      notifyActivityChanged: mockNotifyActivityChanged
    });
    mockLoadUnlockedWalletMaterial.mockImplementation(async () => ({
      state: (mockUseWallet() as { state: Record<string, unknown> }).state,
      privateKey: "11".repeat(32),
      sessionKey: "session-key",
      expiresAt: Date.now() + 60_000
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("opens private XIAN without putting the public draft in navigation", async () => {
    const navigate = jest.fn();
    const screen = await render(<SendScreen navigation={{ navigate } as never} route={{ params: { token: "currency" } } as never} />);
    await fireEvent.press(screen.getByText("Pay privately"));
    expect(navigate).toHaveBeenCalledWith("PrivatePayments", { section: "send" });
    expect(mockEstimateChi).not.toHaveBeenCalled();
  });

  it("does not offer private payments for a token that borrows the XIAN symbol", async () => {
    const wallet = mockUseWallet() as { state: { watchedAssets: unknown[] } };
    wallet.state.watchedAssets.push({ contract: "con_imitation", symbol: "XIAN", name: "Other" });
    const screen = await render(<SendScreen navigation={{ navigate: jest.fn() } as never} route={{ params: { token: "con_imitation" } } as never} />);
    expect(screen.queryByText("Pay privately")).toBeNull();
  });

  it("keeps a private invoice out of the public recipient override", async () => {
    const screen = await render(<SendScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "  XmI1:invoice  ");
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    await fireEvent.press(screen.getByText("Review"));
    expect(screen.getByText("This is a private invoice. Use Pay privately instead.")).toBeTruthy();
    expect(screen.queryByText("Send anyway")).toBeNull();
    expect(mockEstimateChi).not.toHaveBeenCalled();
  });

  it.each([
    { publicKey: "other-account" },
    { rpcUrl: "http://127.0.0.1:27657" },
    { networkPresets: [{ id: "local", chainId: "changed-chain" }, { id: "other", chainId: "other-chain" }] }
  ])(
    "requires a new review when the signing context changes: %j", async (change) => {
      mockEstimateChi.mockImplementation(async () => ({ estimated: 12, supply: 14 }));
      const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
      const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
      const screen = await render(<SendScreen navigation={navigation} route={route} />);
      await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
      await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
      await fireEvent.press(screen.getByText("Review"));
      await waitFor(() => expect(screen.getByText("Send transaction")).toBeTruthy());
      const previous = mockUseWallet() as { state: Record<string, unknown> };
      mockUseWallet.mockReturnValue({ ...previous, state: { ...previous.state, ...change } });
      await screen.rerender(<SendScreen navigation={navigation} route={route} />);
      expect(screen.queryByText("Send transaction")).toBeNull();
      expect(screen.getByText("Review")).toBeTruthy();
      expect(mockSendTransaction).not.toHaveBeenCalled();
    }
  );

  it("discards a simulation that completes after its reviewed account changed", async () => {
    let finish!: (value: { estimated: number; supply: number }) => void;
    mockEstimateChi.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    const pendingReview = fireEvent.press(screen.getByText("Review"));
    await recipientFound();
    expect(mockEstimateChi).toHaveBeenCalled();
    const previous = mockUseWallet() as { state: Record<string, unknown> };
    mockUseWallet.mockReturnValue({ ...previous, state: { ...previous.state, publicKey: "other-account" } });
    await screen.rerender(<SendScreen navigation={navigation} route={route} />);
    await act(async () => { finish({ estimated: 12, supply: 14 }); });
    await pendingReview;
    expect(screen.queryByText("Send transaction")).toBeNull();
    expect(screen.getByText("Review")).toBeTruthy();
  });

  it("reviews and sends the transfer whose fee was estimated while the draft was edited", async () => {
    let finish!: (value: { estimated: number; supply: number }) => void;
    mockEstimateChi.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    mockSendTransaction.mockImplementation(async () => ({ submitted: true, admission: "accepted", finalized: true }));
    const screen = await render(<SendScreen navigation={{ navigate: jest.fn() } as never} route={{ params: { token: "currency" } } as never} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    const pendingReview = fireEvent.press(screen.getByText("Review"));
    await recipientFound();
    expect(mockEstimateChi).toHaveBeenCalled();
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "cd".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "5");
    await act(async () => { finish({ estimated: 12, supply: 14 }); });
    await pendingReview;

    expect(screen.getByText("1 XIAN")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send transaction"));
    expect(mockSendTransaction).toHaveBeenCalledWith(expect.objectContaining({
      kwargs: { to: "ab".repeat(32), amount: 1 }, chi: 14
    }));
  });

  it("does not sign with an account that changes while unlocked material is loaded", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 12, supply: 14 }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    await fireEvent.press(screen.getByText("Review"));
    await waitFor(() => expect(screen.getByText("Send transaction")).toBeTruthy());
    mockLoadUnlockedWalletMaterial.mockImplementation(async () => ({
      state: { publicKey: "other-account" }, privateKey: "22".repeat(32)
    }));
    await fireEvent.press(screen.getByText("Send transaction"));
    expect(mockSendTransaction).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      "Transaction failed.", "danger", expect.objectContaining({
        detail: "Wallet account or network changed. Review the transaction again."
      })
    );
  });

  it("reviews and submits the spendable lowercase spelling of a mixed-case address", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 12, supply: 14 }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true, admission: "accepted", finalized: true, txHash: "CANONICAL"
    }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "aB".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    await fireEvent.press(screen.getByText("Review"));
    await waitFor(() => expect(screen.getByText("Send transaction")).toBeTruthy());
    // Two recipients can share their first and last characters: show all of them.
    expect(screen.getByText("ab".repeat(32)).props.numberOfLines).toBeUndefined();
    expect(mockEstimateChi).toHaveBeenCalledWith(expect.objectContaining({
      kwargs: { to: "ab".repeat(32), amount: 1 }
    }));
    await fireEvent.press(screen.getByText("Send transaction"));
    await waitFor(() => expect(mockSendTransaction).toHaveBeenCalledWith(expect.objectContaining({
      kwargs: { to: "ab".repeat(32), amount: 1 }
    })));
  });

  it.each([
    ["failed", { submitted: true, admission: "unknown", finalized: true, executionFailed: true }],
    ["pending", { submitted: true, admission: "unknown", finalized: false }]
  ])("keeps the %s transaction in activity and leaves the transfer under review", async (_status, outcome) => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 12, supply: 14 }));
    mockSendTransaction.mockImplementation(async () => ({
      txHash: "SENT", ...outcome
    }));
    const navigate = jest.fn();
    const screen = await render(<SendScreen navigation={{ navigate } as never} route={{ params: { token: "currency" } } as never} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
    await fireEvent.press(screen.getByText("Review"));
    await fireEvent.press(await screen.findByText("Send transaction"));

    expect(mockNotifyActivityChanged).toHaveBeenCalledWith(expect.objectContaining({
      txHash: "SENT", ...outcome
    }));
    expect(screen.getByText("Send transaction")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    if (_status === "pending") {
      // The first payment can commit after the receipt timeout. The SDK
      // would then assign a fresh nonce to a second press on this review.
      await fireEvent.press(screen.getByText("Send transaction"));
      expect(mockSendTransaction).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Check Activity/)).toBeTruthy();
      await fireEvent.press(screen.getByText("Edit"));
      await fireEvent.press(screen.getByText("Review"));
      await fireEvent.press(await screen.findByText("Send transaction"));
      expect(mockSendTransaction).toHaveBeenCalledTimes(2);
    }
  });

  // Execution reserves the fee from the XIAN balance first; sending the whole
  // balance cannot also pay it.
  it("sends what is left after the fee with Max", async () => {
    mockEstimateChi.mockImplementation(async () => ({ estimated: 12_000, supply: 12_002 }));
    const screen = await render(<SendScreen navigation={{ navigate: jest.fn() } as never} route={{ params: { token: "currency" } } as never} />);
    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.press(screen.getByText("Max"));
    await fireEvent.press(screen.getByText("Review"));
    expect(await screen.findByText("9007199254741392.85 XIAN")).toBeTruthy();
    expect(mockEstimateChi).toHaveBeenLastCalledWith(expect.objectContaining({
      kwargs: { to: "ab".repeat(32), amount: { __fixed__: "9007199254741392.85" } }
    }));
  });

  it("refuses a typed XIAN amount that leaves no balance for the fee, naming the most it can send", async () => {
    // The wallet supplies the estimate plus the SDK margin; the reservation is on the supply.
    mockEstimateChi.mockImplementation(async () => ({ estimated: 12_000, supply: 12_002 }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByLabelText("Amount"), "9007199254741993");
    await fireEvent.press(screen.getByText("Review"));

    await waitFor(() =>
      expect(
        screen.getByText(
          "The amount plus the network fee (600.1 XIAN) exceeds your XIAN balance. You can spend at most 9007199254741392.85 XIAN."
        )
      ).toBeTruthy()
    );
    expect(screen.queryByText("Send transaction")).toBeNull();
  });

  it("reviews and sends a transfer using bigint-safe parsing", async () => {
    mockEstimateChi.mockImplementation(async () => ({
      estimated: 12_000,
      supply: 12_002
    }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "ABC123"
    }));

    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(
      screen.getByPlaceholderText("0.00"),
      "9007199254740993"
    );
    await fireEvent.press(screen.getByText("Review"));

    await waitFor(() =>
      expect(mockEstimateChi).toHaveBeenCalledWith({
        sender: "sender",
        contract: "currency",
        function: "transfer",
        kwargs: {
          to: "ab".repeat(32),
          amount: 9007199254740993n
        }
      })
    );

    await fireEvent.press(screen.getByText("Send transaction"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith({
        privateKey: "11".repeat(32),
        contract: "currency",
        function: "transfer",
        kwargs: {
          to: "ab".repeat(32),
          amount: 9007199254740993n
        },
        chi: 12_002
      })
    );
    expect(mockShowToast).toHaveBeenNthCalledWith(
      1,
      "Transaction sent.",
      "info",
      expect.objectContaining({
        icon: "info",
        detail: "ABC123",
        action: {
          label: "View transaction",
          url: "http://127.0.0.1:8080/explorer/tx/ABC123"
        }
      })
    );
    await act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(mockShowToast).toHaveBeenNthCalledWith(
      2,
      "Transaction finalized.",
      "success",
      expect.objectContaining({
        icon: "success",
        detail: "ABC123",
        action: {
          label: "View transaction",
          url: "http://127.0.0.1:8080/explorer/tx/ABC123"
        }
      })
    );
    expect(navigation.navigate).toHaveBeenCalledWith("Main");
    expect(mockNotifyActivityChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        txHash: "ABC123",
        sender: "sender",
        contract: "currency",
        function: "transfer",
        admission: "accepted",
        finalized: true,
        kwargs: {
          to: "ab".repeat(32),
          amount: 9007199254740993n
        }
      })
    );
  }, 10_000);

  it("reviews and sends decimal transfers as runtime fixed values", async () => {
    mockEstimateChi.mockImplementation(async () => ({
      estimated: 12_000,
      supply: 12_002
    }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "DEC123"
    }));

    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "ab".repeat(32));
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "12.5");
    await fireEvent.press(screen.getByText("Review"));

    await waitFor(() =>
      expect(mockEstimateChi).toHaveBeenCalledWith({
        sender: "sender",
        contract: "currency",
        function: "transfer",
        kwargs: {
          to: "ab".repeat(32),
          amount: { __fixed__: "12.5" }
        }
      })
    );

    await fireEvent.press(screen.getByText("Send transaction"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith({
        privateKey: "11".repeat(32),
        contract: "currency",
        function: "transfer",
        kwargs: {
          to: "ab".repeat(32),
          amount: { __fixed__: "12.5" }
        },
        chi: 12_002
      })
    );
  });

  describe("a recipient known by name", () => {
    const account = "cd".repeat(32);
    const review = async (typed: string) => {
      const screen = await render(<SendScreen navigation={{ navigate: jest.fn() } as never} route={{ params: { token: "currency" } } as never} />);
      await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), typed);
      await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "1");
      await fireEvent.press(screen.getByText("Review"));
      return screen;
    };
    beforeEach(() => { mockEstimateChi.mockImplementation(async () => ({ estimated: 50, supply: 52 })); });

    it("pays the account behind the name and shows both", async () => {
      mockLookupAccount.mockImplementation(async () => ({ account, name: "alice", image: "data:image/png;base64,AAAA" }));
      const screen = await review("Alice");
      expect(await screen.findByText("alice")).toBeTruthy();
      expect(screen.getByText(account)).toBeTruthy();
      expect(screen.getByTestId("account-picture").props.source).toEqual({ uri: "data:image/png;base64,AAAA" });
      expect(mockEstimateChi).toHaveBeenCalledWith(expect.objectContaining({ kwargs: { to: account, amount: 1 } }));
      await fireEvent.press(screen.getByText("Edit"));
      expect(screen.getByDisplayValue("Alice")).toBeTruthy();
    });

    it("does not load a picture from the web for somebody else's account", async () => {
      mockLookupAccount.mockImplementation(async () => ({ account, name: "alice", image: "https://a.example/me.png" }));
      const screen = await review("alice");
      expect(await screen.findByText("alice")).toBeTruthy();
      expect(screen.queryByTestId("account-picture")).toBeNull();
    });

    it("stops when the name cannot be looked up", async () => {
      mockLookupAccount.mockImplementation(async () => { throw new Error("Network request failed"); });
      const screen = await review("alice");
      expect(await screen.findByText("Network request failed")).toBeTruthy();
      expect(screen.queryByText("Send anyway")).toBeNull();
      expect(mockEstimateChi).not.toHaveBeenCalled();
    });

    it("refuses the name of the paying account", async () => {
      mockLookupAccount.mockImplementation(async () => ({ account: "sender", name: "me1", image: null }));
      const screen = await review("me1");
      expect(await screen.findByText("You can't send tokens to your own address.")).toBeTruthy();
    });

    it("says that nobody has the name", async () => {
      const screen = await review("nobody");
      expect(await screen.findByText(/Nobody on this network has this name/)).toBeTruthy();
      expect(mockEstimateChi).not.toHaveBeenCalled();
    });
  });

  it("allows unrecognized recipients after explicit in-app confirmation", async () => {
    mockEstimateChi.mockImplementation(async () => ({
      estimated: 12_000,
      supply: 12_002
    }));

    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "qwe");
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "5");
    await fireEvent.press(screen.getByText("Review"));

    expect(screen.getByText("Check the recipient")).toBeTruthy();
    expect(mockEstimateChi).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Send anyway"));

    await waitFor(() =>
      expect(mockEstimateChi).toHaveBeenCalledWith({
        sender: "sender",
        contract: "currency",
        function: "transfer",
        kwargs: {
          to: "qwe",
          amount: 5
        }
      })
    );
  });

  it("does not estimate an unrecognized recipient when confirmation is cancelled", async () => {
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof SendScreen>["navigation"];
    const route = { params: { token: "currency" } } as unknown as React.ComponentProps<typeof SendScreen>["route"];
    const screen = await render(<SendScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Name or address"), "qwe");
    await fireEvent.changeText(screen.getByPlaceholderText("0.00"), "5");
    await fireEvent.press(screen.getByText("Review"));

    expect(screen.getByText("Check the recipient")).toBeTruthy();
    await fireEvent.press(screen.getByText("Cancel"));

    expect(mockEstimateChi).not.toHaveBeenCalled();
  });
});
