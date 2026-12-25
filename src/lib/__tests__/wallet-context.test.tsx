import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Text } from "react-native";
import { WalletProvider, useWallet } from "../wallet-context";

const START = 1_800_000_000_000;
const mockExtend = jest.fn(async (): Promise<number | null> => Date.now() + 300_000);

jest.mock("../wallet-controller", () => ({
  createWalletController: () => ({}),
  extendUnlockedSession: () => mockExtend(),
  loadUnlockedWalletMaterial: async () => mockSession
}));
jest.mock("../storage", () => ({
  loadWalletState: async () => mockWallet,
  loadContacts: () => mockLoadContacts(),
  updateWalletState: async (update: (state: unknown) => unknown) => (mockWallet = update(mockWallet))
}));
const mockLoadContacts = jest.fn(async (): Promise<never[]> => []);
const mockSuccessTap = jest.fn();
jest.mock("../haptics", () => ({ successTap: () => mockSuccessTap() }));
const mockLoadIcons = jest.fn(async (state: unknown) => state);
jest.mock("../asset-icons", () => ({ loadMissingAssetIcons: (state: unknown) => mockLoadIcons(state) }));
jest.mock("../network-client", () => ({ rpcClientForState: ({ rpcUrl }: { rpcUrl: string }) => mockNodes[rpcUrl] }));

const mockSavePreferences = jest.fn(async (_: object) => undefined);
jest.mock("../preferences", () => ({ DEFAULT_PREFERENCES: {}, loadPreferences: async () => ({}), savePreferences: (prefs: object) => mockSavePreferences(prefs) }));

let mockWallet: unknown = null;
let mockSession: { expiresAt: number } | null;
/** Each node's answers, given when the test says so. */
const mockNodes: Record<string, { getMultipleBalanceResults: jest.Mock; signingChainId: jest.Mock; lookupAccount: jest.Mock; watchTransfers: jest.Mock }> = {};

const seen: unknown[] = [];
let wallet: ReturnType<typeof useWallet>;
function Page() {
  wallet = useWallet();
  seen.push(wallet.state);
  return <Text>{wallet.state.unlocked ? "open" : "locked"}</Text>;
}

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  mockExtend.mockClear();
  mockWallet = null;
  mockSession = { expiresAt: START + 300_000 };
});
afterEach(() => jest.useRealTimers());

const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

it("locks five minutes after the last touch, not after unlocking", async () => {
  const screen = await render(<WalletProvider><Page /></WalletProvider>);
  await wait(0);
  await wait(240_000);
  const before = seen.length;
  await fireEvent(screen.getByText("open"), "touchStart");
  await wait(299_999);
  expect(screen.getByText("open")).toBeTruthy();
  // Pages must not start over because the time moved.
  expect(seen.length).toBe(before);
  await wait(1);
  expect(screen.getByText("locked")).toBeTruthy();
});

it("does not open a locked wallet at a touch", async () => {
  const screen = await render(<WalletProvider><Page /></WalletProvider>);
  await wait(300_000);
  mockExtend.mockResolvedValueOnce(null);
  await fireEvent(screen.getByText("locked"), "touchStart");
  await wait(0);
  expect(screen.getByText("locked")).toBeTruthy();
});

it("follows a new auto-lock time at once, also a shorter one and none", async () => {
  const screen = await render(<WalletProvider><Page /></WalletProvider>);
  await wait(0);
  mockExtend.mockImplementationOnce(async () => {
    // The time counts from the stored setting.
    expect(mockSavePreferences).toHaveBeenLastCalledWith({ autoLockMinutes: null });
    return Number.MAX_SAFE_INTEGER;
  });
  await act(() => wallet.setAutoLock(null));
  expect(wallet.prefs.autoLockMinutes).toBeNull();
  await wait(40 * 24 * 60 * 60_000);
  expect(screen.getByText("open")).toBeTruthy();

  mockExtend.mockImplementationOnce(async () => Date.now() + 60_000);
  await act(() => wallet.setAutoLock(1));
  await wait(59_999);
  expect(screen.getByText("open")).toBeTruthy();
  await wait(1);
  expect(screen.getByText("locked")).toBeTruthy();
});

describe("what belongs to one network and account", () => {
  const on = (rpcUrl: string, publicKey = "alice") => ({
    publicKey, rpcUrl, activeNetworkId: rpcUrl, networkPresets: [{ id: rpcUrl, name: rpcUrl }],
    watchedAssets: [{ contract: "currency" }], assetNetworkStates: {}
  });
  /** A node whose balance answers wait for the returned function. */
  function node(name: string) {
    const answers: Array<(balance: string | null) => void> = [];
    mockNodes[name] = {
      signingChainId: jest.fn(async () => "xian-1"),
      lookupAccount: jest.fn(async () => null),
      watchTransfers: jest.fn(() => () => undefined),
      getMultipleBalanceResults: jest.fn(() => new Promise((resolve) => {
        answers.push((balance) => resolve([{ contract: "currency", balance, status: balance ? "available" : "unknown" }]));
      }))
    };
    return (balance: string | null) => act(async () => { answers.shift()?.(balance); });
  }
  const show = async (next: object) => {
    mockWallet = next;
    await act(async () => { await wallet.refresh(); void wallet.refreshBalances(); });
  };
  const xian = () => wallet.state.assetBalances.currency;

  it.each([
    ["network", on("b")],
    ["account", on("a", "bob")]
  ])("forgets the balance when the %s changes", async (_what, next) => {
    const answerA = node("a");
    node("b");
    mockWallet = on("a");
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    await answerA("500");
    expect(xian()).toBe("500");
    await act(async () => { await wallet.refresh(); });
    expect(xian()).toBe("500");
    await show(next);
    expect(xian()).toBeUndefined();
  });

  /** A node that has yet to answer for the icon of a token. */
  function slowIcons() {
    let found = (_state: unknown) => {};
    mockLoadIcons.mockImplementationOnce(() => new Promise((resolve) => { found = resolve; }));
    return (state: unknown) => act(async () => found(state));
  }

  it("locks at once, also when the node is slow", async () => {
    node("a");
    mockWallet = on("a");
    const screen = await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    const answer = slowIcons();
    mockSession = null;
    await act(async () => { void wallet.refresh(); });
    expect(screen.getByText("locked")).toBeTruthy();
    await answer({ ...on("a"), watchedAssets: [{ contract: "currency", icon: "data:" }] });
    expect(wallet.state.watchedAssets).toEqual([{ contract: "currency", icon: "data:" }]);
    expect(screen.getByText("locked")).toBeTruthy();
  });

  it.each([
    { watchedAssets: [{ contract: "currency", icon: "data:" }] },
    { assetNetworkStates: { a: { currency: { status: "available" } } } },
  ])("shows what the node tells about the tokens: %j", async (told) => {
    node("a");
    mockWallet = on("a");
    mockLoadIcons.mockImplementationOnce(async (state) => ({ ...(state as object), ...told }));
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    expect(wallet.state).toMatchObject(told);
  });

  it("does not go back to the network it left when its icons come late", async () => {
    node("a"); node("b");
    mockWallet = on("a");
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    const answer = slowIcons();
    await act(async () => { void wallet.refresh(); });
    mockWallet = on("b");
    await act(() => wallet.refresh());
    await answer({ ...on("a"), watchedAssets: [{ contract: "con_a" }] });
    expect(wallet.state).toMatchObject({ rpcUrl: "b", watchedAssets: [{ contract: "currency" }] });
    expect(wallet.rpc).toBe(mockNodes.b);
  });

  it("stays locked when an earlier refresh was still reading the session", async () => {
    node("a");
    mockWallet = on("a");
    const screen = await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    let contactsRead = (_contacts: never[]) => {};
    mockLoadContacts.mockImplementationOnce(() => new Promise((resolve) => { contactsRead = resolve; }));
    await act(async () => { void wallet.refresh(); });
    mockSession = null;
    await act(() => wallet.refresh());
    await act(async () => contactsRead([]));
    expect(screen.getByText("locked")).toBeTruthy();
  });

  it("ignores a late answer from the network it left", async () => {
    const answerA = node("a"), answerB = node("b");
    mockWallet = on("a");
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    await show(on("b"));
    await answerB("7");
    await answerA("500");
    expect(xian()).toBe("7");
    expect(wallet.state.balancesLoading).toBe(false);
  });

  /** An unlocked wallet that shows 500 XIAN, and how its node answers from then on. */
  async function openWith500() {
    const answer = node("a");
    mockWallet = { ...on("a"), watchedAssets: [{ contract: "currency", symbol: "XIAN" }, { contract: "con_token" }, { contract: "con_spam", hidden: true }] };
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    await answer("500");
    expect(xian()).toBe("500");
    return answer;
  }

  it("keeps the known balance when the node gives none", async () => {
    const answer = await openWith500();
    await act(async () => { void wallet.refreshBalances(); });
    expect(xian()).toBe("500");
    await answer(null);
    expect(xian()).toBe("500");
    expect(wallet.state.balancesLoading).toBe(false);
  });

  it("does not let an earlier question overwrite the answer to a later one", async () => {
    await openWith500();
    const waiting: Array<(balance: string) => void> = [];
    mockNodes.a.getMultipleBalanceResults.mockImplementation(() => new Promise((resolve) => {
      waiting.push((balance) => resolve([{ contract: "currency", balance, status: "available" }]));
    }));
    await act(async () => { void wallet.refreshBalances(); });
    await act(async () => { void wallet.refreshBalances(); });
    await act(async () => { waiting[1]("505"); });
    await act(async () => { waiting[0]("500"); });
    expect(xian()).toBe("505");
  });

  it("does not follow transfers on a node of another network", async () => {
    node("a");
    mockNodes.a.signingChainId.mockRejectedValue(new Error("refused"));
    mockWallet = on("a");
    await render(<WalletProvider><Page /></WalletProvider>);
    await wait(0);
    expect(wallet.networkStatus).toBe("unreachable");
    expect(mockNodes.a.watchTransfers).not.toHaveBeenCalled();
  });

  it("follows transfers and says what came in", async () => {
    const answer = await openWith500();
    expect(mockNodes.a.watchTransfers).toHaveBeenCalledTimes(1);
    const [address, contracts, change] = mockNodes.a.watchTransfers.mock.calls[0];
    expect([address, contracts]).toEqual(["alice", ["currency", "con_token"]]);
    await act(async () => change([{ contract: "currency", amount: "5.00" }, { contract: "con_token", amount: "2" }]));
    expect(wallet.toast).toMatchObject({ message: "Received 5 XIAN, 2 con_token", tone: "success" });
    expect(mockSuccessTap).toHaveBeenCalledTimes(1);
    await answer("505");
    expect(xian()).toBe("505");
  });
});
