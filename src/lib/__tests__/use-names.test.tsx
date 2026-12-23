import { act, renderHook } from "@testing-library/react-native";

const mockUseWallet = jest.fn();
const mockOffer = jest.fn();
const mockOwned = jest.fn();

jest.mock("../wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("../storage", () => ({ loadRememberedNames: async (key: string) => [`from ${key}`] }));
jest.mock("@xian-tech/client", () => ({
  nameOffer: (...args: unknown[]) => mockOffer(...args),
  ownedNames: (...args: unknown[]) => mockOwned(...args)
}));

import { useNames } from "../use-names";

const offer = { open: true, price: "5", days: 365, approved: "0" };
const name = (text: string, expires: Date | null = new Date(0)) => ({ name: text, primary: false, expires, avatar: null, image: null });
const rpc = { nameClient: () => "client" };
const wallet = (publicKey: string) => mockUseWallet.mockReturnValue({ rpc, state: { publicKey, rpcUrl: "http://node", activeNetworkId: "local" } });
const passes = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  wallet("alice");
  mockOffer.mockImplementation(async () => offer);
  mockOwned.mockImplementation(async () => ({ names: [name("alice")], complete: true }));
});
afterEach(() => { jest.useRealTimers(); });

it("reads the terms and the names, with those it remembers", async () => {
  const { result } = await renderHook(() => useNames());
  await passes(0);
  expect(result.current).toMatchObject({ offer, owned: { names: [name("alice")] }, error: null });
  expect(mockOwned).toHaveBeenCalledWith("client", "alice", ["from local|http://node|alice"]);
  await passes(10_000);
  expect(mockOwned).toHaveBeenCalledTimes(1);
});

it("asks a network without a registry for nothing else", async () => {
  mockOffer.mockImplementation(async () => null);
  const { result } = await renderHook(() => useNames());
  await passes(0);
  expect(result.current).toMatchObject({ offer: null, owned: { names: [], complete: true } });
  expect(mockOwned).not.toHaveBeenCalled();
});

it("asks again until the start time of a registration is known, also after a failure", async () => {
  mockOwned
    .mockImplementationOnce(async () => ({ names: [name("alice", null)], complete: true }))
    .mockImplementationOnce(async () => { throw new Error("offline"); });
  const { result, unmount } = await renderHook(() => useNames());
  await passes(0);
  expect(result.current.owned?.names[0]?.expires).toBeNull();
  await passes(2_000);
  expect(result.current).toMatchObject({ error: "offline", owned: { names: [name("alice", null)] } });
  await passes(2_000);
  expect(result.current).toMatchObject({ error: null, owned: { names: [name("alice")] } });

  mockOwned.mockImplementation(async () => ({ names: [name("alice", null)], complete: true }));
  await act(async () => { await result.current.reload(); });
  const reads = mockOwned.mock.calls.length;
  await unmount();
  await passes(10_000);
  expect(mockOwned).toHaveBeenCalledTimes(reads);
});

it("reads once at a time, and answers with the latest", async () => {
  let running = 0;
  let owner = "old";
  mockOwned.mockImplementation(async () => {
    expect(++running).toBe(1);
    const names = [name(owner)];
    await new Promise((resolve) => setTimeout(resolve, 100));
    running--;
    return { names, complete: true };
  });
  const { result } = await renderHook(() => useNames());
  await passes(50);
  owner = "new";
  let answer: unknown;
  await act(async () => { void result.current.reload().then((found) => { answer = found; }); });
  await passes(300);
  expect(answer).toMatchObject({ owned: { names: [name("new")] } });
  expect(result.current.owned?.names).toEqual([name("new")]);
});

it("forgets the names of the account before", async () => {
  const { result, rerender } = await renderHook(() => useNames());
  await passes(0);
  mockOwned.mockImplementation(() => new Promise(() => undefined));
  wallet("bob");
  await rerender({});
  expect(result.current.owned).toBeUndefined();
});
