import React from "react";
import { act, configure, fireEvent, render, waitFor } from "@testing-library/react-native";
import { nameCalls } from "@xian-tech/client";

const mockUseWallet = jest.fn();
const mockMaterial = jest.fn();
const mockRemember = jest.fn();
const mockPreventRemove = jest.fn();
const mockSdk = { nameOffer: jest.fn(), ownedNames: jest.fn(), nameStanding: jest.fn(), ownedPictures: jest.fn(), ownedPicture: jest.fn() };

jest.mock("../../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("../../../lib/wallet-controller", () => ({ loadUnlockedWalletMaterial: () => mockMaterial() }));
jest.mock("../../../lib/haptics", () => ({ lightTap: jest.fn(), successTap: jest.fn(), errorTap: jest.fn() }));
jest.mock("../../../lib/storage", () => ({
  loadRememberedNames: async () => [],
  rememberName: (...args: unknown[]) => mockRemember(...args)
}));
jest.mock("@react-navigation/native", () => ({ ...jest.requireActual("@react-navigation/native"), usePreventRemove: (...args: unknown[]) => mockPreventRemove(...args) }));
jest.mock("@xian-tech/client", () => ({
  ...jest.requireActual("@xian-tech/client"),
  ...Object.fromEntries(["nameOffer", "ownedNames", "nameStanding", "ownedPictures", "ownedPicture"].map((name) => [
    name, (...args: unknown[]) => mockSdk[name as keyof typeof mockSdk](...args)
  ]))
}));

import { NamesScreen } from "../NamesScreen";

// The first render loads every component, which takes a while on a busy computer.
configure({ asyncUtilTimeout: 5_000 });

const ACCOUNT = "ab".repeat(32);
const EXPIRES = new Date(Date.UTC(2027, 11, 23, 12));
const picture = { avatar: "xsc005:con_nft/1", title: "Snek", image: "data:image/png;base64,AA" };
const owned = (change = {}) => ({ name: "alice", primary: false, expires: EXPIRES, avatar: null, image: null, ...change });
const FINAL = { submitted: true, admission: "accepted", finalized: true, txHash: "AA" };

let chain: { offer: { open: boolean; price: string; days: number; approved: string } | null; names: ReturnType<typeof owned>[]; complete: boolean };
const estimateChi = jest.fn();
const sendTransaction = jest.fn();
const showToast = jest.fn();
const refreshBalances = jest.fn(async () => undefined);
const setOptions = jest.fn();
const notifyActivityChanged = jest.fn();
const sent = () => sendTransaction.mock.calls.map(([{ contract, function: name, kwargs, chi }]) => ({ contract, function: name, kwargs, chi }));

beforeEach(() => {
  jest.clearAllMocks();
  chain = { offer: { open: true, price: "5", days: 365, approved: "0" }, names: [], complete: true };
  mockSdk.nameOffer.mockImplementation(async () => chain.offer && { ...chain.offer });
  mockSdk.ownedNames.mockImplementation(async () => ({ names: [...chain.names], complete: chain.complete }));
  mockSdk.nameStanding.mockResolvedValue("free");
  mockSdk.ownedPictures.mockResolvedValue([picture]);
  mockSdk.ownedPicture.mockResolvedValue(null);
  estimateChi.mockResolvedValue({ estimated: 100, supply: 102 });
  sendTransaction.mockImplementation(async ({ function: name, kwargs }) => {
    if (name === "approve") chain.offer!.approved = kwargs.amount.__fixed__;
    if (name === "mint_name") chain.names.push(owned({ name: kwargs.name, expires: null as never }));
    if (name === "set_primary_name") chain.names = chain.names.map((item) => ({ ...item, primary: true }));
    return FINAL;
  });
  const state = { publicKey: ACCOUNT, rpcUrl: "http://node", activeNetworkId: "local", networkPresets: [], assetBalances: { currency: "42.5" } };
  mockMaterial.mockImplementation(async () => ({ state, privateKey: "11".repeat(32) }));
  mockUseWallet.mockReturnValue({
    state, rpc: { nameClient: () => ({}), estimateChi, sendTransaction, getChiRate: async () => 25 },
    refreshBalances, showToast, notifyActivityChanged
  });
});

const open = () => render(<NamesScreen navigation={{ setOptions } as never} route={{} as never} />);
const lookUp = async (screen: Awaited<ReturnType<typeof open>>, text: string) => {
  await fireEvent.changeText(await screen.findByLabelText("Name"), text);
  await fireEvent.press(screen.getByLabelText("Look up"));
};
/** The way back that the system offers: a swipe, the header or the back button. */
const goBack = () => act(async () => mockPreventRemove.mock.calls.at(-1)![1]());
const lockedIn = () => mockPreventRemove.mock.calls.at(-1)![0];

it("registers a free name: approval of the price, review, then waiting for its start", async () => {
  const screen = await open();
  expect(await screen.findByText("Get a name")).toBeTruthy();
  expect(screen.getByText(/others can pay you without your address/)).toBeTruthy();
  // The keyboard would push the button out of sight below a picture.
  expect(screen.queryByText("No names yet")).toBeNull();
  expect(screen.getByText(/5 XIAN for 365 days/)).toBeTruthy();
  await lookUp(screen, " Alice ");
  expect(await screen.findByText("This name is free")).toBeTruthy();
  expect(screen.getByText("42.5 XIAN")).toBeTruthy();
  expect(screen.getByText(/Step 1 of 2/)).toBeTruthy();

  await fireEvent.press(screen.getByLabelText("Approve 5 XIAN"));
  expect(await screen.findByLabelText("Register name")).toBeTruthy();
  expect(mockRemember).not.toHaveBeenCalled();
  mockRemember.mockImplementation(() => { expect(sendTransaction).toHaveBeenCalledTimes(1); });
  await fireEvent.press(screen.getByLabelText("Register name"));

  expect(await screen.findByText(/next block/)).toBeTruthy();
  expect(mockRemember).toHaveBeenCalledWith(`local|http://node|${ACCOUNT}`, "alice");
  expect(sent()).toEqual([{ ...nameCalls.approve("5"), chi: 102 }, { ...nameCalls.register("alice"), chi: 102 }]);
  expect(refreshBalances).toHaveBeenCalled();
  expect(notifyActivityChanged.mock.calls.map(([entry]) => [entry.function, entry.sender])).toEqual([["approve", ACCOUNT], ["mint_name", ACCOUNT]]);
  await fireEvent.press(screen.getByText("Use as my name"));
  expect(estimateChi).toHaveBeenCalledTimes(2);
});

it("says why a name cannot be registered", async () => {
  const screen = await open();
  for (const [standing, reason] of [["taken", "somebody else"], ["contract", "contract"], ["invalid", "3 to 32"]] as const) {
    mockSdk.nameStanding.mockResolvedValue(standing);
    await lookUp(screen, "alice");
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining(reason), "warning"));
  }
});

it("offers nothing where no names are sold, and only looks up where registration is closed", async () => {
  chain.offer = null;
  const none = await open();
  expect(await none.findByText("No names here")).toBeTruthy();
  expect(none.queryByLabelText("Look up")).toBeNull();
  await none.unmount();

  chain.offer = { open: false, price: "5", days: 365, approved: "0" };
  const screen = await open();
  expect(await screen.findByText(/does not register new names/)).toBeTruthy();
  await lookUp(screen, "carol");
  await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining("at the moment"), "warning"));
});

it("remembers a name of the account that the node could not list", async () => {
  chain.complete = false;
  mockSdk.nameStanding.mockResolvedValue("own");
  mockRemember.mockImplementation(() => { chain.names = [owned()]; });
  const screen = await open();
  expect(await screen.findByText(/no index/)).toBeTruthy();
  await lookUp(screen, "alice");
  expect(await screen.findByText(/Yours until .*2027/)).toBeTruthy();
});

it("reports a failure and reads again on request", async () => {
  mockSdk.ownedNames.mockRejectedValueOnce(new Error("offline"));
  const screen = await open();
  expect(await screen.findByText(/offline/)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Try again"));
  expect(await screen.findByText("Get a name")).toBeTruthy();
});

it("does not ask for a transaction the balance cannot pay", async () => {
  chain.offer!.price = "43";
  const screen = await open();
  await lookUp(screen, "alice");
  await fireEvent.press(await screen.findByLabelText("Approve 43 XIAN"));
  await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining("43 XIAN"), "danger"));
  expect(sendTransaction).not.toHaveBeenCalled();
  await screen.unmount();

  chain.offer = { open: true, price: "42", days: 365, approved: "42" };
  const again = await open();
  await lookUp(again, "alice");
  await fireEvent.press(await again.findByLabelText("Review"));
  await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining("network fee"), "danger"));
  expect(again.queryByLabelText("Register name")).toBeNull();
});

it("goes back step by step, and not while a transaction is on its way", async () => {
  chain.names = [owned()];
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Renew"));
  // A renewal adds to the time that is left.
  expect(screen.getByText(/2028/)).toBeTruthy();
  expect(setOptions).toHaveBeenLastCalledWith({ title: "Renew" });
  chain.offer!.approved = "5";
  sendTransaction.mockResolvedValueOnce({ submitted: true, admission: "rejected", finalized: false, txHash: "BB" });
  await fireEvent.press(screen.getByLabelText("Approve 5 XIAN"));
  expect(await screen.findByText("365 days")).toBeTruthy();
  expect(notifyActivityChanged).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Cancel"));
  expect(await screen.findByText(/Step 2 of 2/)).toBeTruthy();
  await goBack();
  expect(await screen.findByText(/Yours until/)).toBeTruthy();
  expect(lockedIn()).toBe(true);

  let finish: (result: unknown) => void = () => undefined;
  sendTransaction.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await fireEvent.press(screen.getByText("Use as my name"));
  await fireEvent.press(await screen.findByLabelText("Use this name"));
  await goBack();
  expect(screen.getByText(/Choosing alice/)).toBeTruthy();
  await act(async () => finish({ submitted: true, admission: "unknown", finalized: false, txHash: "AA" }));
  // It may still commit: the same review must not send it twice.
  expect(await screen.findByText(/Transaction pending/)).toBeTruthy();
  await goBack();
  await goBack();
  expect(await screen.findByText("Get another name")).toBeTruthy();
  expect(lockedIn()).toBe(false);
  expect(setOptions).toHaveBeenLastCalledWith({ title: "Names" });
});

it("makes a name the primary one, and sets and removes its picture", async () => {
  chain.names = [owned()];
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Use as my name"));
  await fireEvent.press(await screen.findByLabelText("Use this name"));
  expect(await screen.findByText("Primary name")).toBeTruthy();
  expect(screen.queryByText("Use as my name")).toBeNull();

  await fireEvent.press(screen.getByText("Picture"));
  await fireEvent.press(await screen.findByText("Another NFT of yours"));
  expect(screen.queryByText("Remove picture")).toBeNull();
  await fireEvent.changeText(await screen.findByLabelText("Collection and token"), "con_nft/2");
  await fireEvent.press(screen.getByLabelText("Review"));
  await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining("no such NFT"), "warning"));
  chain.names = [owned({ primary: true, avatar: picture.avatar as never, image: picture.image as never })];
  await fireEvent.press(await screen.findByText("Snek"));
  await fireEvent.press(await screen.findByLabelText("Set picture"));
  await fireEvent.press(await screen.findByText("Picture"));
  // The one in use is marked, and not offered again.
  await fireEvent.press(await screen.findByText("Snek"));
  expect(screen.getByText("In use")).toBeTruthy();
  await fireEvent.press(screen.getByText("Remove picture"));
  await fireEvent.press(await screen.findByLabelText("Remove picture"));
  await waitFor(() => expect(sendTransaction).toHaveBeenCalledTimes(3));
  expect(sent()).toEqual([nameCalls.choose("alice"), nameCalls.picture("alice", picture.avatar), nameCalls.picture("alice", null)].map((call) => ({ ...call, chi: 102 })));
  await screen.findByText("Primary name");
});

it("says when a transaction was not sent, and lets the user send it again", async () => {
  chain.names = [owned()];
  sendTransaction.mockRejectedValueOnce(new Error("Connection lost"));
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Use as my name"));
  await fireEvent.press(await screen.findByLabelText("Use this name"));
  await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("Your name did not change.", "danger", expect.objectContaining({ detail: "Connection lost" })));
  await fireEvent.press(await screen.findByLabelText("Use this name"));
  expect(await screen.findByText("Primary name")).toBeTruthy();
});

it("keeps a call that failed on the chain in the activity", async () => {
  chain.names = [owned()];
  sendTransaction.mockResolvedValueOnce({ ...FINAL, executionFailed: true, message: "Name expired" });
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Use as my name"));
  await fireEvent.press(await screen.findByLabelText("Use this name"));
  expect(await screen.findByLabelText("Use this name")).toBeTruthy();
  expect(notifyActivityChanged).toHaveBeenCalledWith(expect.objectContaining({ function: "set_primary_name", executionFailed: true }));
});

it("warns before a name expires, and puts the renewal first", async () => {
  chain.names = [owned({ expires: new Date(Date.now() + 86_400_000) })];
  const screen = await open();
  await fireEvent.press(await screen.findByText("Expires soon"));
  expect(screen.getByText(/others can register it/)).toBeTruthy();
  const rows = screen.getAllByText(/^(Renew|Picture|Use as my name)$/).map((row) => row.props.children);
  expect(rows).toEqual(["Renew", "Use as my name", "Picture"]);
});

it("asks for collection and token right away when it finds no NFT", async () => {
  chain.names = [owned({ avatar: "xsc005:con_nft/sold" as never })];
  mockSdk.ownedPictures.mockRejectedValue(new Error("no index"));
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Picture"));
  expect(await screen.findByText("No NFTs found")).toBeTruthy();
  expect(screen.getByLabelText("Collection and token")).toBeTruthy();
  // The record of an NFT that was sold has no picture, and still can go.
  expect(screen.getByText("Remove picture")).toBeTruthy();
});

it("starts over when the account changes, and drops what was asked for the one before", async () => {
  let answer: (standing: string) => void = () => undefined;
  mockSdk.nameStanding.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  const props = { navigation: { setOptions } as never, route: {} as never };
  const screen = await render(<NamesScreen {...props} />);
  await lookUp(screen, "alice");
  const before = mockUseWallet() as { state: object };
  mockUseWallet.mockReturnValue({ ...before, state: { ...before.state, publicKey: "cd".repeat(32) } });
  await screen.rerender(<NamesScreen {...props} />);
  await act(async () => answer("free"));
  expect(await screen.findByText("Get a name")).toBeTruthy();
  expect(screen.queryByText("This name is free")).toBeNull();
});

it("shows the new price when it rose during the approval", async () => {
  sendTransaction.mockImplementationOnce(async () => {
    chain.offer = { open: true, price: "6", days: 365, approved: "5" };
    return FINAL;
  });
  const screen = await open();
  await lookUp(screen, "alice");
  await fireEvent.press(await screen.findByLabelText("Approve 5 XIAN"));
  expect(await screen.findByLabelText("Approve 6 XIAN")).toBeTruthy();
  expect(estimateChi).toHaveBeenCalledTimes(1);
});

it("counts the price only against what costs it", async () => {
  chain.names = [owned()];
  const wallet = mockUseWallet() as { state: { assetBalances: { currency: string } } };
  wallet.state.assetBalances.currency = "5";
  const screen = await open();
  await fireEvent.press(await screen.findByText("alice"));
  await fireEvent.press(screen.getByText("Use as my name"));
  expect(await screen.findByLabelText("Use this name")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Cancel"));
  await fireEvent.press(await screen.findByText("Renew"));
  await fireEvent.press(await screen.findByLabelText("Approve 5 XIAN"));
  await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining("network fee"), "danger"));
  expect(sent()).toEqual([{ ...nameCalls.approve("5"), chi: 102 }]);
});
