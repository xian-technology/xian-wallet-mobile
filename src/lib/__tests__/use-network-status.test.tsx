import { act, renderHook } from "@testing-library/react-native";
import { ChainMismatchError } from "../network-security";
import type { XianRpcClient } from "../rpc-client";
import { useNetworkStatus } from "../use-network-status";

const node = (signingChainId: () => Promise<string>) => ({ signingChainId: jest.fn(signingChainId) });
const never = () => new Promise<string>(() => undefined);
const watch = (rpc: object, watching = true) =>
  renderHook(({ rpc, watching }: { rpc: object; watching: boolean }) => useNetworkStatus(rpc as XianRpcClient, watching), { initialProps: { rpc, watching } });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it.each([
  ["ready", async () => "xian-1"],
  ["unreachable", async () => ""],
  ["unreachable", async () => { throw new Error("refused"); }],
  ["mismatch", async () => { throw new ChainMismatchError("other", "xian-1"); }]
])("finds a node %s", async (status, answer) => {
  const { result } = await watch(node(answer));
  await wait(0);
  expect(result.current.networkStatus).toBe(status);
});

it("gives a silent node three seconds", async () => {
  const { result } = await watch(node(never));
  await wait(2_999);
  expect(result.current.networkStatus).toBe("checking");
  await wait(1);
  expect(result.current.networkStatus).toBe("unreachable");
});

it("asks again every half minute, and not while the wallet is locked", async () => {
  const rpc = node(async () => "xian-1");
  const { rerender } = await watch(rpc);
  await wait(30_000);
  expect(rpc.signingChainId).toHaveBeenCalledTimes(2);
  await rerender({ rpc, watching: false });
  await wait(60_000);
  expect(rpc.signingChainId).toHaveBeenCalledTimes(2);
});

it("does not take the last network's answer for this one's", async () => {
  const { result, rerender } = await watch(node(never));
  await rerender({ rpc: node(async () => "xian-1"), watching: true });
  await wait(3_000);
  expect(result.current.networkStatus).toBe("ready");
});
