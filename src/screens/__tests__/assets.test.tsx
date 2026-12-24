import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AccountSwitcher } from "../../components/AccountSwitcher";
import { HomeScreen } from "../HomeScreen";
import { ManageAssetsScreen } from "../ManageAssetsScreen";
import { TokenDetailScreen } from "../TokenDetailScreen";

const mockUseWallet = jest.fn();
const mockNavigate = jest.fn();
const mockUpdateWalletState = jest.fn();
const mockLoadDexSnapshot = jest.fn();
const mockLoadDexAvailability = jest.fn();

jest.mock("../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("../../lib/storage", () => ({
  updateWalletState: (update: unknown) => mockUpdateWalletState(update),
  loadDexAvailability: () => mockLoadDexAvailability(),
  saveDexAvailability: async () => undefined
}));
const mockToggleFiat = jest.fn();
let mockFiat: { value: string; unit: string } | null = null;
jest.mock("../../lib/use-fiat-balance", () => ({ useFiatBalance: () => ({ fiat: mockFiat, currency: "EUR", toggle: mockToggleFiat }) }));
jest.mock("../../lib/dex", () => ({ DEX_ROUTER: "con_dex", dexNetworkKey: () => "local", loadDexSnapshot: () => mockLoadDexSnapshot() }));
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate })
}));

const alice = { index: 0, publicKey: "a".repeat(64), name: "Alice" };
const bob = { index: 1, publicKey: "b".repeat(64), name: "Bob" };
const xian = { contract: "currency", name: "Xian", symbol: "XIAN", decimals: 8 };
const rose = { contract: "con_rose", name: "Rose", symbol: "RSE", decimals: 2, order: 1 };
const rpc = { getTokenMetadata: jest.fn(), getTokenBalances: jest.fn() };
const mockSuccessTap = jest.fn();
jest.mock("../../lib/haptics", () => ({ ...jest.requireActual("../../lib/haptics"), successTap: () => mockSuccessTap() }));
const refresh = jest.fn(async () => undefined);
const refreshBalances = jest.fn(async () => undefined);
const showToast = jest.fn();
const switchAccount = jest.fn(async () => undefined);
const goBack = jest.fn();
const navigation = { navigate: mockNavigate, goBack } as never;
const route = { params: { contract: "con_rose" } } as never;

function wallet(state: object = {}, prefs: object = {}) {
  mockUseWallet.mockReturnValue({
    state: {
      publicKey: alice.publicKey, accounts: [alice, bob], activeAccountIndex: 0, activeNetworkId: "local", activeNetworkName: "Local node",
      watchedAssets: [xian, rose], assetNetworkStates: {}, assetBalances: { currency: "1234.5", con_rose: "7" }, balancesLoading: false, ...state
    },
    prefs: { phraseUnsaved: false, quickActionsPosition: "top", hideQuickActionLabels: false, ...prefs },
    controller: { switchAccount }, rpc, networkStatus: "ready", checkNetwork: async () => "ready", refresh, refreshBalances, showToast
  });
}

const stored = { activeNetworkId: "local", watchedAssets: [xian, rose], assetNetworkStates: {} };
const savedState = () => mockUpdateWalletState.mock.calls.at(-1)![0](stored);

beforeEach(() => {
  jest.clearAllMocks();
  mockLoadDexAvailability.mockResolvedValue(null);
  rpc.getTokenBalances.mockResolvedValue([]);
  mockLoadDexSnapshot.mockResolvedValue({ available: false, reason: "No DEX here." });
  wallet();
});

it.each([
  ["unreachable", "The network cannot be reached"],
  ["mismatch", "This node runs a different chain"]
])("Home warns of a network that is %s, and leads to the networks", async (networkStatus, title) => {
  wallet();
  mockUseWallet.mockReturnValue({ ...mockUseWallet(), networkStatus });
  const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
  await fireEvent.press(screen.getByText(title));
  expect(mockNavigate).toHaveBeenCalledWith("Networks");
});

describe("home", () => {
  it("switches the balance between XIAN and the user's currency at a tap", async () => {
    const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    await fireEvent.press(screen.getByRole("button", { name: "1,234.5 XIAN" }));
    expect(mockToggleFiat).toHaveBeenCalledTimes(1);
    mockFiat = { value: "≈ 308.63", unit: "EUR" };
    await screen.rerender(<HomeScreen navigation={navigation} route={{} as never} />);
    mockFiat = null;
    expect(screen.getByRole("button", { name: "≈ 308.63 EUR" })).toBeTruthy();
  });

  it("leads to every action, and to a swap only where there is a DEX", async () => {
    const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    await waitFor(() => expect(screen.getByLabelText("Swap").props.accessibilityHint).toBe("No DEX here."));
    await fireEvent.press(screen.getByLabelText("Send"));
    await fireEvent.press(screen.getByLabelText("Receive"));
    await fireEvent.press(screen.getByLabelText("Private"));
    await fireEvent.press(screen.getByLabelText("Swap"));
    expect(mockNavigate.mock.calls.map(([page]) => page)).toEqual(["Send", "Receive", "PrivatePayments"]);

    mockLoadDexSnapshot.mockResolvedValue({ available: true });
    const withDex = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    await waitFor(() => expect(withDex.getByLabelText("Swap").props.accessibilityHint).toBeUndefined());
    await fireEvent.press(withDex.getByLabelText("Swap"));
    expect(mockNavigate).toHaveBeenLastCalledWith("Trade");
  });

  it("reminds of an unsaved recovery phrase until it is saved", async () => {
    wallet({}, { phraseUnsaved: true });
    const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    await fireEvent.press(screen.getByText("Save your recovery phrase"));
    expect(mockNavigate).toHaveBeenCalledWith("RecoveryPhrase");
    wallet();
    await screen.rerender(<HomeScreen navigation={navigation} route={{} as never} />);
    expect(screen.queryByText("Save your recovery phrase")).toBeNull();
  });

  it("opens an asset and says how many are left out", async () => {
    wallet({ assetNetworkStates: { local: { con_rose: { hidden: true } } } });
    const hidden = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    expect(hidden.queryByText("RSE")).toBeNull();
    expect(hidden.getByText("1 hidden")).toBeTruthy();
    await fireEvent.press(hidden.getByText("Manage"));
    expect(mockNavigate).toHaveBeenLastCalledWith("ManageAssets");
    wallet();
    const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
    await fireEvent.press(screen.getByText("RSE"));
    expect(mockNavigate).toHaveBeenLastCalledWith("TokenDetail", { contract: "con_rose" });
  });
});

describe("the asset list", () => {
  it("adds a token by its contract", async () => {
    rpc.getTokenMetadata.mockResolvedValue({ name: "Lily", symbol: "LLY" });
    const screen = await render(<ManageAssetsScreen />);
    await fireEvent.changeText(screen.getByLabelText("Add a token"), " con_lily ");
    await fireEvent.press(screen.getByText("Add"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Added LLY.", "success"));
    expect(savedState().watchedAssets.at(-1)).toMatchObject({ contract: "con_lily", symbol: "LLY" });
    expect(screen.getByLabelText("Add a token").props.value).toBe("");
  });

  it("adds nothing twice and nothing that is no token", async () => {
    const screen = await render(<ManageAssetsScreen />);
    await fireEvent.changeText(screen.getByLabelText("Add a token"), "con_rose");
    await fireEvent.press(screen.getByText("Add"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Already in your list.", "warning"));
    rpc.getTokenMetadata.mockResolvedValue({});
    await fireEvent.changeText(screen.getByLabelText("Add a token"), "con_chat");
    await fireEvent.press(screen.getByText("Add"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("No token found at con_chat.", "danger"));
    expect(mockUpdateWalletState).not.toHaveBeenCalled();
  });

  it("hides an asset and puts another first", async () => {
    const screen = await render(<ManageAssetsScreen />);
    await fireEvent(screen.getByLabelText("Show RSE"), "valueChange", false);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(savedState().assetNetworkStates.local.con_rose.hidden).toBe(true);
    await fireEvent(screen.getByLabelText("Position of RSE"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    await waitFor(() => expect(mockUpdateWalletState).toHaveBeenCalledTimes(2));
    expect(savedState().watchedAssets.map(({ contract, order }: { contract: string; order: number }) => [contract, order])).toEqual([["currency", 1], ["con_rose", 0]]);
  });
});

describe("one asset", () => {
  it("counts from the decimals the balance is written with when the token names none", async () => {
    wallet({ watchedAssets: [xian, { ...rose, decimals: undefined }], assetBalances: { con_rose: "254.4092803159" } });
    const screen = await render(<TokenDetailScreen navigation={navigation} route={route} />);
    expect(screen.getByText("8")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Fewer decimals"));
    await waitFor(() => expect(mockUpdateWalletState).toHaveBeenCalled());
    expect(savedState().watchedAssets[1].decimals).toBe(7);
  });

  it("changes how many decimals are shown", async () => {
    const screen = await render(<TokenDetailScreen navigation={navigation} route={route} />);
    await fireEvent.press(screen.getByLabelText("More decimals"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(savedState().watchedAssets[1].decimals).toBe(3);
  });

  it("leaves the list after a yes, but never the network's own coin", async () => {
    const screen = await render(<TokenDetailScreen navigation={navigation} route={route} />);
    await fireEvent.press(screen.getByText("Remove from my list"));
    await fireEvent.press(screen.getByText("Remove"));
    await waitFor(() => expect(goBack).toHaveBeenCalled());
    expect(savedState().watchedAssets).toEqual([xian]);
    const native = await render(<TokenDetailScreen navigation={navigation} route={{ params: { contract: "currency" } } as never} />);
    expect(native.queryByText("Remove from my list")).toBeNull();
  });
});

it("changes the account from the header", async () => {
  const screen = await render(<AccountSwitcher />);
  await fireEvent.press(screen.getByLabelText("Alice. Change account"));
  await fireEvent.press(screen.getByText("Bob"));
  await waitFor(() => expect(switchAccount).toHaveBeenCalledWith(1));
  await waitFor(() => expect(screen.queryByText("Manage accounts")).toBeNull());
});

it("keeps showing a known token balance while it is read again", async () => {
  wallet({ balancesLoading: true, assetBalances: { currency: "1224.5", con_rose: "8.25" } });
  const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
  expect(screen.getByText("8.25")).toBeTruthy();
  expect(screen.queryByText("…")).toBeNull();
});

describe("tokens the user owns but has not listed", () => {
  const held = (contract: string, symbol: string, balance = "9.96") => ({ contract, symbol, name: `${symbol} token`, balance });
  const home = () => render(<HomeScreen navigation={navigation} route={{} as never} />);

  it("shows them on Home with their balance, and lists one at a tap", async () => {
    rpc.getTokenBalances.mockResolvedValue([held("currency", "XIAN"), held("con_rose", "RSE"), held("con_xdt", "XDT")]);
    rpc.getTokenMetadata.mockResolvedValue({ name: "XDT token", symbol: "XDT", logoUrl: null, logoSvg: null });
    const screen = await home();
    expect(await screen.findByText("Found on your address")).toBeTruthy();
    expect(rpc.getTokenBalances).toHaveBeenCalledWith(alice.publicKey);
    expect(screen.getByText("XDT token · con_xdt")).toBeTruthy();
    expect(screen.getByText("9.96")).toBeTruthy();
    expect(screen.getAllByText("RSE")).toHaveLength(1);
    expect(screen.getByText(/Anyone can send you a token with any name/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add XDT, con_xdt"));
    await waitFor(() => expect(mockUpdateWalletState).toHaveBeenCalled());
    expect(savedState().watchedAssets.at(-1)).toMatchObject({ contract: "con_xdt", symbol: "XDT" });
  });

  it("looks again when the balances were refreshed", async () => {
    const screen = await home();
    await waitFor(() => expect(rpc.getTokenBalances).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Found on your address")).toBeNull();
    rpc.getTokenBalances.mockResolvedValue([held("con_xdt", "XDT")]);
    wallet({ assetBalances: { currency: "1224.5" } });
    await screen.rerender(<HomeScreen navigation={navigation} route={{} as never} />);
    expect(await screen.findByText("Found on your address")).toBeTruthy();
  });

  it("does not let many tokens fill Home: the rest is under Manage", async () => {
    rpc.getTokenBalances.mockResolvedValue(["ONE", "TWO", "THREE", "FOUR", "FIVE"].map((name) => held(`con_${name}`, name)));
    const screen = await home();
    expect(await screen.findByText("THREE")).toBeTruthy();
    expect(screen.queryByText("FOUR")).toBeNull();
    await fireEvent.press(screen.getByText("2 more"));
    expect(mockNavigate).toHaveBeenLastCalledWith("ManageAssets");
    const manage = await render(<ManageAssetsScreen />);
    expect(await manage.findByText("FIVE")).toBeTruthy();
  });

  it("shows nothing of another account while its own tokens load, or when they cannot be read", async () => {
    rpc.getTokenBalances.mockResolvedValue([held("con_xdt", "XDT")]);
    const screen = await home();
    expect(await screen.findByText("XDT")).toBeTruthy();
    rpc.getTokenBalances.mockRejectedValue(new Error("Offline"));
    wallet({ publicKey: bob.publicKey });
    await screen.rerender(<HomeScreen navigation={navigation} route={{} as never} />);
    expect(screen.queryByText("XDT")).toBeNull();
  });
});

it("vibrates once Home has finished refreshing, not before", async () => {
  let finish = () => undefined as void;
  refreshBalances.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(undefined); }));
  const screen = await render(<HomeScreen navigation={navigation} route={{} as never} />);
  const control = () => screen.container.queryAll(({ props }) => props.refreshControl != null)[0]!.props.refreshControl.props;
  let pulled: Promise<void>;
  await act(async () => { pulled = control().onRefresh(); });
  expect(control().refreshing).toBe(true);
  expect(mockSuccessTap).not.toHaveBeenCalled();
  await act(async () => { finish(); await pulled; });
  expect(control().refreshing).toBe(false);
  expect(mockSuccessTap).toHaveBeenCalledTimes(1);
});
