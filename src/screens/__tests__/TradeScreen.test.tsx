import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockUseWallet = jest.fn() as jest.Mock;
const mockLoadUnlockedWalletMaterial = jest.fn() as jest.Mock;
const mockLoadDexAvailability = jest.fn() as jest.Mock;
const mockSaveDexAvailability = jest.fn() as jest.Mock;

jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => mockUseWallet()
}));

jest.mock("../../lib/storage", () => ({
  loadDexAvailability: (...args: unknown[]) => mockLoadDexAvailability(...args),
  saveDexAvailability: (...args: unknown[]) => mockSaveDexAvailability(...args),
}));

jest.mock("../../lib/wallet-controller", () => ({
  loadUnlockedWalletMaterial: () => mockLoadUnlockedWalletMaterial()
}));

jest.mock("../../lib/haptics", () => ({
  lightTap: jest.fn(),
  successTap: jest.fn(),
  errorTap: jest.fn()
}));

import { TradeScreen } from "../TradeScreen";

describe("TradeScreen", () => {
  const mockGetContractMethods = jest.fn() as jest.Mock;
  const mockGetState = jest.fn() as jest.Mock;
  const mockGetTokenMetadata = jest.fn() as jest.Mock;
  const mockGetBalanceResult = jest.fn() as jest.Mock;
  const mockCall = jest.fn() as jest.Mock;
  const mockEstimateChi = jest.fn() as jest.Mock;
  const mockSendTransaction = jest.fn() as jest.Mock;
  const mockGetChiRate = jest.fn() as jest.Mock;
  const mockRefreshBalances = jest.fn(async () => undefined) as jest.Mock;
  const mockShowToast = jest.fn() as jest.Mock;
  const mockNotifyActivityChanged = jest.fn() as jest.Mock;
  let approved = false;
  let feeOnTransfer = false;
  /** Two more tokens in a pool that shares none with the first. */
  let separatePool = false;
  // Enough XIAN for the swaps below and their fee (12_002 chi supplied at 20 = 600.1 XIAN).
  let xianBalance = "1000";

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    approved = false;
    feeOnTransfer = false;
    separatePool = false;
    xianBalance = "1000";
    mockLoadDexAvailability.mockImplementation(async () => null);
    mockSaveDexAvailability.mockImplementation(async () => undefined);
    mockLoadUnlockedWalletMaterial.mockImplementation(async () => ({
      state: (mockUseWallet() as { state: Record<string, unknown> }).state,
      privateKey: "11".repeat(32),
      sessionKey: "session-key",
      expiresAt: Date.now() + 60_000
    }));
    mockGetContractMethods.mockImplementation(async () => [
      { name: "swapExactTokensForTokens", arguments: [] }
    ]);
    mockGetState.mockImplementation(async (...args: unknown[]) => {
      const [contract, variable, keys = []] = args as [string, string, string[]?];
      const key = `${contract}.${variable}:${keys.join(":")}`;
      const values: Record<string, unknown> = {
        "con_pairs.pairs_num:": separatePool ? 2 : 1,
        "con_pairs.pairs:2:token0": "con_far",
        "con_pairs.pairs:2:token1": "con_farther",
        "con_pairs.pairs:2:reserve0": "100",
        "con_pairs.pairs:2:reserve1": "200",
        "con_pairs.pairs:2:totalSupply": "100",
        "con_pairs.pairs:1:token0": "currency",
        "con_pairs.pairs:1:token1": "con_wtt",
        "con_pairs.pairs:1:reserve0": "100",
        "con_pairs.pairs:1:reserve1": "200",
        "con_pairs.pairs:1:totalSupply": "100",
        "con_pairs.pairs:1:blockTimestampLast": "123",
        "con_pairs.pairs:1:creationTime": "2026-06-05",
        "currency.metadata:precision": 8,
        "con_wtt.metadata:precision": 8,
        "currency.approvals:sender:con_dex": approved ? "2000" : "0",
        "con_wtt.approvals:sender:con_dex": "0",
        "con_dex.fee_on_transfer_tokens:currency": feeOnTransfer,
        "con_dex.fee_on_transfer_tokens:con_wtt": false,
      };
      return values[key] ?? null;
    });
    mockGetTokenMetadata.mockImplementation(async (...args: unknown[]) => {
      const [contract] = args as [string];
      return {
      contract,
      name: contract === "currency" ? "Xian" : "Wallet Test Token",
      symbol: { currency: "XIAN", con_wtt: "WTT" }[contract] ?? contract.toUpperCase(),
      logoUrl: null,
      logoSvg: null,
      };
    });
    mockGetBalanceResult.mockImplementation(async (...args: unknown[]) => {
      const [, contract] = args as [string, string];
      return {
        contract,
        balance: contract === "currency" ? xianBalance : "0",
        status: "available",
      };
    });
    mockCall.mockImplementation(async () => 30);
    mockGetChiRate.mockImplementation(async () => 20);
    mockEstimateChi.mockImplementation(async (...args: unknown[]) => {
      const [request] = args as [{ contract: string }];
      const estimated = request.contract === "con_dex" ? 12_000 : 8_000;
      return { estimated, supply: estimated + 2 };
    });
    mockSendTransaction.mockImplementation(async (...args: unknown[]) => {
      const [request] = args as [{ contract: string }];
      if (request.contract === "currency") {
        approved = true;
        return {
          submitted: true,
          admission: "accepted",
          finalized: true,
          txHash: "APPROVE123",
        };
      }
      return {
        submitted: true,
        admission: "accepted",
        finalized: true,
        txHash: "SWAP123",
      };
    });
    mockUseWallet.mockReturnValue({
      state: {
        publicKey: "sender",
        activeNetworkId: "local",
        activeNetworkName: "Local node",
        rpcUrl: "http://127.0.0.1:26657",
        dashboardUrl: "http://127.0.0.1:8080",
        watchedAssets: [{ contract: "currency", name: "Xian", symbol: "XIAN" }],
      },
      rpc: {
        getContractMethods: mockGetContractMethods,
        getState: mockGetState,
        getTokenMetadata: mockGetTokenMetadata,
        getBalanceResult: mockGetBalanceResult,
        call: mockCall,
        estimateChi: mockEstimateChi,
        sendTransaction: mockSendTransaction,
        getChiRate: mockGetChiRate,
      },
      refreshBalances: mockRefreshBalances,
      showToast: mockShowToast,
      notifyActivityChanged: mockNotifyActivityChanged,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Execution reserves the fee from the XIAN balance first; a swap from XIAN
  // that leaves nothing for it passes CheckTx, fails on chain and pays the fee.
  it("refuses a swap from XIAN that leaves no balance for the fee", async () => {
    xianBalance = "500";
    approved = true;
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof TradeScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof TradeScreen>["route"];
    const screen = await render(<TradeScreen navigation={navigation} route={route} />);

    await waitFor(() => expect(screen.getByText("Enter amount")).toBeTruthy());
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    await waitFor(() => expect(screen.getByText("Review swap")).toBeTruthy());
    await fireEvent.press(screen.getByText("Review swap"));

    await waitFor(() =>
      expect(screen.getByText("Your XIAN balance does not cover the network fee (600.1 XIAN).")).toBeTruthy()
    );
    expect(screen.queryByText("Swap summary")).toBeNull();
  });

  it("takes the fee out of Max when it pays with XIAN", async () => {
    xianBalance = "605.5";
    approved = true;
    const screen = await render(<TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await screen.findByText("Enter amount");
    await fireEvent.press(screen.getByText("Max"));
    await fireEvent.press(await screen.findByText("Review swap"));
    expect(await screen.findByText("Swap summary")).toBeTruthy();
    expect(mockEstimateChi).toHaveBeenLastCalledWith(expect.objectContaining({
      kwargs: expect.objectContaining({ amountIn: { __fixed__: "5.35" } })
    }));
  });

  it("keeps Max at the whole balance when the approval's fee has lowered it", async () => {
    xianBalance = "2000";
    mockSendTransaction.mockImplementation(async () => {
      approved = true;
      xianBalance = "1599.9";
      return { submitted: true, admission: "accepted", finalized: true, txHash: "APPROVE123" };
    });
    const screen = await render(<TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await screen.findByText("Enter amount");
    await fireEvent.press(screen.getByText("Max"));
    await fireEvent.press(await screen.findByText("Approve XIAN"));
    await fireEvent.press(await screen.findByText("Review swap"));
    expect(await screen.findByText("Swap summary")).toBeTruthy();
    // 1599.9 less the fee of the swap, with one chi to spare.
    expect(mockEstimateChi).toHaveBeenLastCalledWith(expect.objectContaining({
      kwargs: expect.objectContaining({ amountIn: { __fixed__: "999.75" } })
    }));
  });

  it("does not ask for an amount when no pool connects the tokens", async () => {
    separatePool = true;
    const screen = await render(<TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await screen.findByText("Enter amount");
    expect(screen.getByLabelText("You receive: CON_FAR. Change")).toBeTruthy();
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    expect(await screen.findByText("No route")).toBeTruthy();
    expect(screen.queryByText("Enter amount")).toBeNull();
  });

  it("keeps the simulated swap function when market data refreshes during review", async () => {
    approved = true;
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof TradeScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof TradeScreen>["route"];
    const view = <TradeScreen navigation={navigation} route={route} />;
    const screen = await render(view);
    await waitFor(() => expect(screen.getByText("Enter amount")).toBeTruthy());
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    await fireEvent.press(screen.getByText("Review swap"));
    await waitFor(() => expect(screen.getByText("con_dex.swapExactTokensForTokens")).toBeTruthy());
    expect(mockEstimateChi).toHaveBeenCalledWith(expect.objectContaining({
      function: "swapExactTokensForTokens",
    }));

    feeOnTransfer = true;
    const { state, ...wallet } = mockUseWallet() as { state: Record<string, unknown> };
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, assetBalances: { currency: "999" } } });
    await screen.rerender(<TradeScreen navigation={navigation} route={route} />);
    await waitFor(() => expect(mockSaveDexAvailability).toHaveBeenCalledTimes(2));

    expect(screen.getByText("con_dex.swapExactTokensForTokens")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send swap"));
    await waitFor(() => expect(mockSendTransaction).toHaveBeenCalledWith(expect.objectContaining({
      function: "swapExactTokensForTokens",
    })));
  });

  it("leaves the page alone when balances were read again and nothing changed", async () => {
    approved = true;
    const view = () => <TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />;
    const screen = await render(view());
    await screen.findByText("Enter amount");
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    await screen.findByText("Review swap");
    mockGetTokenMetadata.mockClear();
    const { state, ...wallet } = mockUseWallet() as { state: Record<string, unknown> };
    // Every half minute the wallet marks the balances as loading, then puts the answer in.
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, balancesLoading: true } });
    await screen.rerender(view());
    expect(screen.queryByLabelText("Loading markets…")).toBeNull();
    expect(screen.getByText("Review swap")).toBeTruthy();
    expect(mockGetTokenMetadata).not.toHaveBeenCalled();
  });

  it("shows a received amount without taking the page away", async () => {
    xianBalance = "0.5";
    approved = true;
    const view = () => <TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />;
    const screen = await render(view());
    await screen.findByText("Enter amount");
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    expect(await screen.findByText("Not enough XIAN")).toBeTruthy();
    xianBalance = "1000";
    let nodeAnswers = () => {};
    mockGetContractMethods.mockImplementationOnce(() => new Promise((resolve) => {
      nodeAnswers = () => resolve([{ name: "swapExactTokensForTokens", arguments: [] }]);
    }));
    const { state, ...wallet } = mockUseWallet() as { state: Record<string, unknown> };
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, assetBalances: { currency: "1000" } } });
    await screen.rerender(view());
    expect(screen.queryByLabelText("Loading markets…")).toBeNull();
    await act(async () => nodeAnswers());
    expect(await screen.findByText("Review swap")).toBeTruthy();

    // The node is gone at the next change: what the page has stays.
    mockGetContractMethods.mockImplementationOnce(async () => { throw new Error("offline"); });
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, assetBalances: { currency: "1001" } } });
    await screen.rerender(view());
    expect(screen.getByText("Review swap")).toBeTruthy();
    expect(screen.queryByText(/is not deployed/)).toBeNull();
  });

  it("ends a reload that was asked for although balances change and the node fails meanwhile", async () => {
    approved = true;
    const view = () => <TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />;
    const screen = await render(view());
    await screen.findByText("Enter amount");
    await fireEvent.press(screen.getByText(/^Limits:/));
    let nodeAnswers = () => {};
    mockGetContractMethods.mockImplementationOnce(() => new Promise((resolve) => {
      nodeAnswers = () => resolve([{ name: "swapExactTokensForTokens", arguments: [] }]);
    }));
    await fireEvent.press(screen.getByText("Reload markets"));
    expect(screen.getByLabelText("Loading markets…")).toBeTruthy();
    mockGetContractMethods.mockImplementationOnce(async () => { throw new Error("offline"); });
    const { state, ...wallet } = mockUseWallet() as { state: Record<string, unknown> };
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, assetBalances: { currency: "999" } } });
    await screen.rerender(view());
    await act(async () => nodeAnswers());
    expect(await screen.findByText("Enter amount")).toBeTruthy();
    expect(screen.queryByLabelText("Loading markets…")).toBeNull();
  });

  it("ignores the markets of a network that was left while they loaded", async () => {
    const view = () => <TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />;
    let oldNetwork = () => {};
    mockGetContractMethods.mockImplementationOnce(() => new Promise((resolve) => { oldNetwork = () => resolve([]); }));
    const screen = await render(view());
    const { state, ...wallet } = mockUseWallet() as { state: Record<string, unknown> };
    mockUseWallet.mockReturnValue({ ...wallet, state: { ...state, activeNetworkId: "other", rpcUrl: "http://other" } });
    await screen.rerender(view());
    await screen.findByText("Enter amount");
    await act(async () => oldNetwork());
    expect(screen.queryByText(/is not deployed/)).toBeNull();
    expect(screen.getByText("Enter amount")).toBeTruthy();
  });

  it("does not resend an unresolved swap from the same review", async () => {
    approved = true;
    mockSendTransaction.mockImplementation(async () => ({
      submitted: true, admission: "unknown", finalized: false, txHash: "SWAP"
    }));
    const screen = await render(<TradeScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await screen.findByText("Enter amount");
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    await fireEvent.press(await screen.findByText("Review swap"));
    await fireEvent.press(await screen.findByText("Send swap"));
    await fireEvent.press(await screen.findByText("Send swap"));
    expect(mockSendTransaction).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Check Activity/)).toBeTruthy();
  });

  it("approves the input token and sends the swap through con_dex", async () => {
    const navigation = { navigate: jest.fn() } as unknown as React.ComponentProps<typeof TradeScreen>["navigation"];
    const route = {} as unknown as React.ComponentProps<typeof TradeScreen>["route"];
    const screen = await render(<TradeScreen navigation={navigation} route={route} />);

    await waitFor(() => expect(screen.getByText("Enter amount")).toBeTruthy());
    await fireEvent.changeText(screen.getAllByPlaceholderText("0.00")[0], "1");
    await waitFor(() => expect(screen.getByText("Approve XIAN")).toBeTruthy());
    await fireEvent.press(screen.getByText("Approve XIAN"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenCalledWith({
        privateKey: "11".repeat(32),
        contract: "currency",
        function: "approve",
        kwargs: { amount: { __fixed__: "1" }, to: "con_dex" },
        chi: 8_002,
      })
    );
    await waitFor(() =>
      expect(
        screen.getByText("Approval complete. Review and send the swap.")
      ).toBeTruthy()
    );
    await waitFor(() => expect(screen.getByText("Review swap")).toBeTruthy());

    await fireEvent.press(screen.getByText("Review swap"));
    await waitFor(() => expect(screen.getByText("Swap summary")).toBeTruthy());
    expect(screen.getByText("1.95457289 WTT")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send swap"));

    await waitFor(() =>
      expect(mockSendTransaction).toHaveBeenLastCalledWith({
        privateKey: "11".repeat(32),
        contract: "con_dex",
        function: "swapExactTokensForTokens",
        kwargs: expect.objectContaining({
          amountIn: { __fixed__: "1" },
          amountOutMin: { __fixed__: "1.95457289" },
          path: [1],
          src: "currency",
          to: "sender",
        }),
        chi: 12_002,
      })
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      "Swap transaction sent.",
      "info",
      expect.objectContaining({
        action: {
          label: "View transaction",
          url: "http://127.0.0.1:8080/explorer/tx/SWAP123"
        }
      })
    );
    await act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(mockNotifyActivityChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        txHash: "SWAP123",
        sender: "sender",
        contract: "con_dex",
        function: "swapExactTokensForTokens",
      })
    );
    expect(navigation.navigate).toHaveBeenCalledWith("Main");
  }, 10_000);
});
