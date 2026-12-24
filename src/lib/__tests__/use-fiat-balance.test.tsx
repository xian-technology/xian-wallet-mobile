import { act, renderHook } from "@testing-library/react-native";

const mockUseWallet = jest.fn();
const mockDollars = jest.fn();
const mockRate = jest.fn();
jest.mock("../wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("../fiat", () => ({
  ...jest.requireActual("../fiat"),
  loadXianDollars: (...args: unknown[]) => mockDollars(...args),
  loadDollarRate: (currency: string) => mockRate(currency)
}));

import { FiatProblem } from "../fiat";
import { useFiatBalance } from "../use-fiat-balance";

const showToast = jest.fn();
const updatePrefs = jest.fn(async () => undefined);
function wallet({ showFiat = false, dollarToken = "con_usd", balance = "100", network = "local" } = {}) {
  mockUseWallet.mockReturnValue({
    rpc: "rpc", showToast, updatePrefs,
    prefs: { showFiat, fiatCurrency: "EUR" },
    state: { activeNetworkId: network, networkPresets: [{ id: network, dollarToken }], assetBalances: { currency: balance } }
  });
}
beforeEach(() => {
  jest.clearAllMocks();
  mockDollars.mockResolvedValue(0.25);
  mockRate.mockResolvedValue(0.5);
  wallet();
});

it("asks for no price until the amount is tapped, and then keeps showing it", async () => {
  const { result, rerender } = await renderHook(() => useFiatBalance());
  expect(result.current.fiat).toBeNull();
  expect(mockDollars).not.toHaveBeenCalled();
  await act(() => result.current.toggle());
  expect(mockDollars).toHaveBeenCalledWith("rpc", "con_usd");
  expect(updatePrefs).toHaveBeenCalledWith({ showFiat: true });
  wallet({ showFiat: true });
  await rerender({});
  expect(result.current.fiat).toEqual({ value: "≈ 12.50", unit: "EUR" });
  await act(() => result.current.toggle());
  expect(updatePrefs).toHaveBeenLastCalledWith({ showFiat: false });
});

it.each([
  ["no dollar token", () => wallet({ dollarToken: "" }), "To see EUR, set a dollar token for this network in Settings → Networks."],
  ["no price", () => mockDollars.mockRejectedValue(new FiatProblem("No price here.")), "No price here."],
  ["no node", () => mockDollars.mockRejectedValue(new Error("http://10.0.0.1 failed")), "The price of XIAN could not be loaded."]
])("stays with XIAN and says why when there is %s", async (_, given, message) => {
  given();
  const { result } = await renderHook(() => useFiatBalance());
  await act(() => result.current.toggle());
  expect(showToast).toHaveBeenCalledWith(message, "warning");
  expect(updatePrefs).not.toHaveBeenCalled();
});

it("falls back to XIAN when the price is gone at the next start", async () => {
  mockDollars.mockRejectedValue(new Error("offline"));
  wallet({ showFiat: true });
  const { result } = await renderHook(() => useFiatBalance());
  await act(async () => undefined);
  expect(result.current.fiat).toBeNull();
  expect(showToast).not.toHaveBeenCalled();
});

it("never shows the price of the network it left", async () => {
  wallet({ showFiat: true });
  const { result, rerender } = await renderHook(() => useFiatBalance());
  await act(async () => undefined);
  expect(result.current.fiat?.value).toBe("≈ 12.50");
  mockDollars.mockReturnValue(new Promise(() => undefined));
  wallet({ showFiat: true, network: "other" });
  await rerender({});
  expect(result.current.fiat).toEqual({ value: "…", unit: "EUR" });
});
