import { act, renderHook } from "@testing-library/react-native";
import type { XianRpcClient } from "../rpc-client";
import { useAccountProfile } from "../use-account-profile";

type Input = { rpc: object; account?: string; network: string; watching: boolean; balances?: object };
const alice = { account: "a", name: "alice", image: null };
const node = (answer: () => Promise<unknown>) => ({ lookupAccount: jest.fn(answer) });
const never = () => new Promise(() => undefined);
const watch = async (initialProps: Input) => {
  const hook = await renderHook(({ rpc, account, network, watching, balances }: Input) =>
    useAccountProfile(rpc as XianRpcClient, account, network, watching, balances), { initialProps });
  await act(async () => undefined);
  return hook;
};

it("finds the name of the account in use", async () => {
  const rpc = node(async () => alice);
  const { result } = await watch({ rpc, account: "a", network: "n", watching: true });
  expect(result.current).toMatchObject(alice);
  expect(rpc.lookupAccount).toHaveBeenCalledWith("a");
});

it("asks nothing while the wallet is locked", async () => {
  const rpc = node(async () => alice);
  const { result } = await watch({ rpc, account: "a", network: "n", watching: false });
  expect(result.current).toBeNull();
  expect(rpc.lookupAccount).not.toHaveBeenCalled();
});

it.each([
  ["another account", { account: "b", network: "n" }],
  ["another network", { account: "a", network: "m" }]
])("does not keep the name for %s", async (_what, change) => {
  const { result, rerender } = await watch({ rpc: node(async () => alice), account: "a", network: "n", watching: true });
  await rerender({ rpc: node(never), watching: true, ...change });
  expect(result.current).toBeNull();
});

it("shows no name when the node does not answer", async () => {
  const { result } = await watch({ rpc: node(async () => { throw new Error("offline"); }), account: "a", network: "n", watching: true });
  expect(result.current).toBeNull();
});

it("looks again when the balances are read again, and keeps the name until then", async () => {
  const answers = [alice, { ...alice, name: "shop" }];
  const rpc = node(async () => answers.shift());
  const at = { rpc, account: "a", network: "n", watching: true };
  const { result, rerender } = await watch({ ...at, balances: {} });
  expect(result.current).toMatchObject(alice);
  await rerender({ ...at, balances: {} });
  await act(async () => undefined);
  expect(result.current).toMatchObject({ name: "shop" });
  expect(rpc.lookupAccount).toHaveBeenCalledTimes(2);
});

it("ignores an answer that arrives after a newer one", async () => {
  const answers: Array<(profile: object) => void> = [];
  const rpc = node(() => new Promise((resolve) => { answers.push(resolve); }));
  const at = { rpc, account: "a", network: "n", watching: true };
  const { result, rerender } = await watch({ ...at, balances: {} });
  await rerender({ ...at, balances: {} });
  await act(async () => { answers[1]!({ ...alice, name: "shop" }); });
  await act(async () => { answers[0]!(alice); });
  expect(result.current).toMatchObject({ name: "shop" });
});
