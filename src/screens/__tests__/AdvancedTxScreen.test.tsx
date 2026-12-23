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

import { AdvancedTxScreen } from "../AdvancedTxScreen";

describe("AdvancedTxScreen", () => {
  const mockGetContractMethods = jest.fn() as jest.Mock;
  const mockGetChiRate = jest.fn() as jest.Mock;
  const mockEstimateChi = jest.fn() as jest.Mock;
  const mockSendTransaction = jest.fn() as jest.Mock;
  const mockRefreshBalances = jest.fn(async () => undefined) as jest.Mock;
  const mockShowToast = jest.fn() as jest.Mock;
  const mockNotifyActivityChanged = jest.fn() as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockUseWallet.mockReturnValue({
      state: {
        publicKey: "sender",
        rpcUrl: "http://127.0.0.1:26657",
        dashboardUrl: "http://127.0.0.1:8080"
      },
      rpc: {
        getContractMethods: mockGetContractMethods,
        getChiRate: mockGetChiRate,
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
    mockGetChiRate.mockImplementation(async () => 20);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("says which argument is wrong, until it is changed", async () => {
    mockGetContractMethods.mockImplementation(async () => [{ name: "transfer", arguments: [{ name: "amount", type: "decimal" }] }]);
    const props = { navigation: { navigate: jest.fn() }, route: {} } as unknown as React.ComponentProps<typeof AdvancedTxScreen>;
    const screen = await render(<AdvancedTxScreen {...props} />);
    await fireEvent.changeText(screen.getByLabelText("Contract"), "currency");
    await act(async () => { jest.advanceTimersByTime(500); });
    await fireEvent.press(await screen.findByText("transfer"));
    await fireEvent.press(screen.getByText("Review transaction"));
    expect(await screen.findByText("amount: Enter a number.")).toBeTruthy();
    expect(mockEstimateChi).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("amount (decimal)"), "1");
    expect(screen.queryByText("amount: Enter a number.")).toBeNull();
  });

  it("forgets the function when the contract changes, and says when there is no such contract", async () => {
    mockGetContractMethods.mockImplementation(async (name) =>
      name === "currency" ? [{ name: "transfer", arguments: [] }] : name === "con_other" ? [{ name: "mint", arguments: [] }] : []);
    const props = { navigation: { navigate: jest.fn() }, route: {} } as unknown as React.ComponentProps<typeof AdvancedTxScreen>;
    const screen = await render(<AdvancedTxScreen {...props} />);
    const open = async (name: string) => {
      await fireEvent.changeText(screen.getByLabelText("Contract"), name);
      await act(async () => { jest.advanceTimersByTime(500); });
    };
    await open("currency");
    await fireEvent.press(await screen.findByText("transfer"));
    await open("con_other");
    await screen.findByText("mint");
    await fireEvent.press(screen.getByText("Review transaction"));
    expect(await screen.findByText("Contract and function are required.")).toBeTruthy();
    await open("con_nope");
    expect(await screen.findByText("This network has no contract with that name.")).toBeTruthy();
  });

  it("shows amounts and times on the review as they were entered", async () => {
    mockGetContractMethods.mockImplementation(async () => [
      { name: "swap", arguments: [{ name: "amount", type: "decimal" }, { name: "deadline", type: "datetime.datetime" }] }
    ]);
    mockEstimateChi.mockImplementation(async () => ({ estimated: 100, supply: 102 }));
    const props = { navigation: { navigate: jest.fn() }, route: {} } as unknown as React.ComponentProps<typeof AdvancedTxScreen>;
    const screen = await render(<AdvancedTxScreen {...props} />);
    await fireEvent.changeText(screen.getByLabelText("Contract"), "con_dex");
    await act(async () => { jest.advanceTimersByTime(500); });
    await fireEvent.press(await screen.findByText("swap"));
    await fireEvent.changeText(screen.getByLabelText("amount (decimal)"), "1.5");
    await fireEvent.changeText(screen.getByLabelText("deadline (datetime.datetime)"), "2026-12-31 23:59");
    await fireEvent.press(screen.getByText("Review transaction"));
    expect(await screen.findByText("2026-12-31 23:59:00 UTC")).toBeTruthy();
    expect(screen.getByText("1.5")).toBeTruthy();
  });

  it("preserves a dictionary argument named __proto__ as an own transaction field", async () => {
    mockGetContractMethods.mockImplementation(async () => [{ name: "inspect", arguments: [{ name: "__proto__", type: "dict" }] }]);
    mockEstimateChi.mockImplementation(async () => ({ estimated: 100, supply: 102 }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof AdvancedTxScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof AdvancedTxScreen>["route"];
    const screen = await render(<AdvancedTxScreen navigation={navigation} route={route} />);
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_inspect");
    await act(async () => { jest.advanceTimersByTime(500); });
    await waitFor(() => expect(screen.getByText("inspect")).toBeTruthy());
    await fireEvent.press(screen.getByText("inspect"));
    await fireEvent.changeText(screen.getByPlaceholderText('{"key": 1}'), '{"amount":1}');
    await fireEvent.press(screen.getByText("Review transaction"));
    await waitFor(() => expect(mockEstimateChi).toHaveBeenCalled());
    const kwargs = (mockEstimateChi.mock.calls[0][0] as { kwargs: Record<string, unknown> }).kwargs;
    expect(Object.hasOwn(kwargs, "__proto__")).toBe(true);
    expect(kwargs["__proto__"]).toEqual({ amount: 1 });
  });

  it("does not resend an unresolved contract call from the same review", async () => {
    mockGetContractMethods.mockImplementation(async () => [{ name: "ping", arguments: [] }]);
    mockEstimateChi.mockImplementation(async () => ({ estimated: 312, supply: 314 }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true, admission: "unknown", finalized: false, txHash: "CALL"
    }));
    const screen = await render(<AdvancedTxScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_token");
    await act(async () => { jest.advanceTimersByTime(500); });
    await fireEvent.press(await screen.findByText("ping"));
    await fireEvent.press(screen.getByText("Review transaction"));
    await fireEvent.press(await screen.findByText("Send transaction"));
    await fireEvent.press(await screen.findByText("Send transaction"));
    expect(mockSendTransaction).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Check Activity/)).toBeTruthy();
  });

  it("warns what a generous manual chi limit costs and sends the estimate on request", async () => {
    mockGetContractMethods.mockImplementation(async () => [{ name: "ping", arguments: [] }]);
    mockEstimateChi.mockImplementation(async () => ({ estimated: 312, supply: 314 }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "ABC"
    }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof AdvancedTxScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof AdvancedTxScreen>["route"];
    const screen = await render(<AdvancedTxScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_token");
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await waitFor(() => expect(screen.getByText("ping")).toBeTruthy());
    await fireEvent.press(screen.getByText("ping"));
    await fireEvent.changeText(screen.getByPlaceholderText("Auto-estimate"), "50000");
    await fireEvent.press(screen.getByText("Review transaction"));

    await waitFor(() => expect(screen.getByText(/x what the call needs \(312 chi\)/)).toBeTruthy());
    await fireEvent.press(screen.getByText("Use estimate (314 chi)"));
    expect(screen.queryByText(/what the call needs/)).toBeNull();
    await fireEvent.press(screen.getByText("Send transaction"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith(expect.objectContaining({ function: "ping", chi: 314 }))
    );
  });

  it("loads contract methods and preserves typed kwargs with manual bigint chi", async () => {
    mockGetContractMethods.mockImplementation(async () => [
      {
        name: "mint",
        arguments: [
          { name: "count", type: "int" },
          { name: "amount", type: "decimal" },
          { name: "config", type: "dict" },
          { name: "flag", type: "bool" }
        ]
      }
    ]);
    mockEstimateChi.mockImplementation(async () => ({
      estimated: 10_000,
      supply: 10_002
    }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "XYZ789"
    }));

    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof AdvancedTxScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof AdvancedTxScreen>["route"];
    const screen = await render(<AdvancedTxScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_token");
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => expect(screen.getByText("mint")).toBeTruthy());
    await fireEvent.press(screen.getByText("mint"));
    await fireEvent.changeText(screen.getByPlaceholderText("int value"), "9007199254740993");
    await fireEvent.changeText(screen.getByPlaceholderText("decimal value"), "12.5");
    await fireEvent.changeText(
      screen.getByPlaceholderText('{"key": 1}'),
      "{\"mode\":\"fast\"}"
    );
    await fireEvent.changeText(screen.getByPlaceholderText("true or false"), "true");
    await fireEvent.changeText(screen.getByPlaceholderText("Auto-estimate"), "9007199254740995");
    await fireEvent.press(screen.getByText("Review transaction"));

    // The manual limit is simulated only to tell what its unused chi costs.
    await waitFor(() => expect(mockEstimateChi).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("Send transaction")).toBeTruthy());

    await fireEvent.press(screen.getByText("Send transaction"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith({
        privateKey: "11".repeat(32),
        contract: "con_token",
        function: "mint",
        kwargs: {
          count: 9007199254740993n,
          amount: { __fixed__: "12.5" },
          config: { mode: "fast" },
          flag: true
        },
        chi: 9007199254740995n
      })
    );
    expect(mockShowToast).toHaveBeenNthCalledWith(
      1,
      "Transaction sent.",
      "info",
      expect.objectContaining({
        icon: "info",
        detail: "XYZ789",
        action: {
          label: "View transaction",
          url: "http://127.0.0.1:8080/explorer/tx/XYZ789"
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
        detail: "XYZ789",
        action: {
          label: "View transaction",
          url: "http://127.0.0.1:8080/explorer/tx/XYZ789"
        }
      })
    );
    expect(navigation.navigate).toHaveBeenCalledWith("Main");
    expect(mockNotifyActivityChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        txHash: "XYZ789",
        sender: "sender",
        contract: "con_token",
        function: "mint",
        admission: "accepted",
        finalized: true,
        kwargs: {
          count: 9007199254740993n,
          amount: { __fixed__: "12.5" },
          config: { mode: "fast" },
          flag: true
        }
      })
    );
  });

  it("supplies the simulated chi plus the margin when chi is auto-estimated", async () => {
    mockGetContractMethods.mockImplementation(async () => []);
    mockEstimateChi.mockImplementation(async () => ({
      estimated: 10_000,
      supply: 10_002
    }));
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true,
      admission: "accepted",
      finalized: true,
      txHash: "AUTO123"
    }));

    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof AdvancedTxScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof AdvancedTxScreen>["route"];
    const screen = await render(<AdvancedTxScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "currency");
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. transfer"), "approve");
    await fireEvent.press(screen.getByText("Review transaction"));

    await waitFor(() =>
      expect(mockEstimateChi).toHaveBeenCalledWith({
        sender: "sender",
        contract: "currency",
        function: "approve",
        kwargs: {}
      })
    );

    await fireEvent.press(screen.getByText("Send transaction"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith({
        privateKey: "11".repeat(32),
        contract: "currency",
        function: "approve",
        kwargs: {},
        chi: 10_002
      })
    );
  });

  it("reviews and sends the call and fee budget captured before a pending simulation", async () => {
    let finishEstimate!: (estimate: { estimated: number; supply: number }) => void;
    mockEstimateChi.mockImplementation(() => new Promise(resolve => { finishEstimate = resolve; }));
    mockGetContractMethods.mockImplementation(async () => []);
    mockSendTransaction.mockImplementation(async () => ({ submitted: true, admission: "accepted", finalized: true }));
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof AdvancedTxScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof AdvancedTxScreen>["route"];
    const screen = await render(<AdvancedTxScreen navigation={navigation} route={route} />);

    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_first");
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. transfer"), "inspect");
    const pendingReview = fireEvent.press(screen.getByText("Review transaction"));
    await waitFor(() => expect(mockEstimateChi).toHaveBeenCalledWith(
      expect.objectContaining({ contract: "con_first", function: "inspect" })
    ));
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. currency"), "con_second");
    await fireEvent.changeText(screen.getByPlaceholderText("Auto-estimate"), "300");
    await act(async () => { finishEstimate({ estimated: 99, supply: 100 }); });
    await pendingReview;

    expect(screen.getByText("con_first")).toBeTruthy();
    expect(screen.getByText("5 XIAN (100 chi)")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send transaction"));
    await waitFor(() => expect(mockSendTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ contract: "con_first", function: "inspect", chi: 100 })
    ));
  });
});
