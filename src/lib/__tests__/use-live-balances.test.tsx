import { AppState, type AppStateStatus } from "react-native";
import { act, renderHook } from "@testing-library/react-native";
import { useLiveBalances } from "../use-live-balances";

const refreshBalances = jest.fn(async () => undefined);
const onReceived = jest.fn();
const stop = jest.fn();
const watchTransfers = jest.fn((..._args: unknown[]) => stop);
const rpc = { watchTransfers };
let say: (status: AppStateStatus) => void;

const PROPS = {
  rpc, account: "local|alice", address: "alice", contracts: ["currency"], open: true, reachable: true, refreshBalances, onReceived
};
const live = (props: object = {}) =>
  renderHook((next: object) => useLiveBalances(next as never), { initialProps: { ...PROPS, ...props } });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const app = (status: AppStateStatus) => act(async () => { AppState.currentState = status; say(status); });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  AppState.currentState = "active";
  jest.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    say = listener as typeof say;
    return { remove: jest.fn() } as never;
  });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it("reads balances at once and every half minute", async () => {
  await live();
  expect(refreshBalances).toHaveBeenCalledTimes(1);
  await wait(30_000);
  expect(refreshBalances).toHaveBeenCalledTimes(2);
});

it("does nothing in a locked wallet", async () => {
  await live({ open: false });
  await wait(60_000);
  expect(refreshBalances).not.toHaveBeenCalled();
  expect(watchTransfers).not.toHaveBeenCalled();
});

it("rests in the background and reads balances on return", async () => {
  await live();
  await app("background");
  expect(stop).toHaveBeenCalledTimes(1);
  await wait(120_000);
  expect(refreshBalances).toHaveBeenCalledTimes(1);

  await app("active");
  expect(refreshBalances).toHaveBeenCalledTimes(2);
  expect(watchTransfers).toHaveBeenCalledTimes(2);
});

it("rests from the start when it is opened behind the lock of the phone", async () => {
  AppState.currentState = "background";
  await live();
  await wait(60_000);
  expect(refreshBalances).not.toHaveBeenCalled();
  expect(watchTransfers).not.toHaveBeenCalled();
});

it("goes on under the notification shade", async () => {
  await live();
  await app("inactive");
  expect(stop).not.toHaveBeenCalled();
});

it("reads balances for every transfer and passes on what came in", async () => {
  await live();
  expect(watchTransfers).toHaveBeenCalledWith("alice", ["currency"], expect.any(Function));
  const change = watchTransfers.mock.calls[0][2] as (received: object[]) => void;
  await act(async () => change([]));
  expect(refreshBalances).toHaveBeenCalledTimes(2);
  expect(onReceived).not.toHaveBeenCalled();
  await act(async () => change([{ contract: "currency", amount: "5" }]));
  expect(refreshBalances).toHaveBeenCalledTimes(3);
  expect(onReceived).toHaveBeenCalledWith([{ contract: "currency", amount: "5" }]);
});

it("listens only to a node that answers for the right network", async () => {
  const { rerender } = await live({ reachable: false });
  expect(watchTransfers).not.toHaveBeenCalled();
  await rerender({ ...PROPS });
  expect(watchTransfers).toHaveBeenCalledTimes(1);
});

it("keeps its connection when only the way to say it changes", async () => {
  const { rerender } = await live();
  const latest = jest.fn();
  await rerender({ ...PROPS, onReceived: latest });
  expect(watchTransfers).toHaveBeenCalledTimes(1);
  const change = watchTransfers.mock.calls[0][2] as (received: object[]) => void;
  await act(async () => change([{ contract: "currency", amount: "5" }]));
  expect(latest).toHaveBeenCalledTimes(1);
  expect(onReceived).not.toHaveBeenCalled();
});

it("listens anew for other tokens or another account, and only then", async () => {
  const { rerender } = await live();
  await rerender({ ...PROPS, contracts: ["currency"] });
  expect(watchTransfers).toHaveBeenCalledTimes(1);
  await rerender({ ...PROPS, contracts: ["currency", "con_token"] });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(watchTransfers).toHaveBeenCalledTimes(2);
  expect(refreshBalances).toHaveBeenCalledTimes(1);
  await rerender({ ...PROPS, contracts: ["currency", "con_token"], account: "local|bob", address: "bob" });
  expect(watchTransfers).toHaveBeenLastCalledWith("bob", ["currency", "con_token"], expect.any(Function));
  expect(refreshBalances).toHaveBeenCalledTimes(2);
});
