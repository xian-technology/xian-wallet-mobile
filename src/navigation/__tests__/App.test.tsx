import React from "react";
import { Text } from "react-native";
import { render } from "@testing-library/react-native";
import { expect, it, jest } from "@jest/globals";

const mockWatch = jest.fn(() => () => undefined);
let mockUnlocked = true;

jest.mock("expo-font", () => ({ useFonts: () => [true, null] }));
jest.mock("react-native-safe-area-context", () => {
  const mock = jest.requireActual<{ default: object }>("react-native-safe-area-context/jest/mock");
  return mock.default;
});
jest.mock("../../lib/crypto-polyfill", () => ({}));
jest.mock("../../lib/walletconnect", () => ({ watchWalletConnectLinks: () => mockWatch() }));
jest.mock("../../lib/wallet-context", () => ({
  WalletProvider: ({ children }: { children: unknown }) => children,
  useWallet: () => ({ state: { loading: false, hasWallet: true, unlocked: mockUnlocked }, toast: null })
}));
jest.mock("@xian-tech/client", () => ({}), { virtual: true });
jest.mock("@xian-tech/provider", () => ({}), { virtual: true });
jest.mock("react-native-qrcode-svg", () => () => null);
jest.mock("../../components/AccountSwitcher", () => ({ AccountSwitcher: () => null }));
jest.mock("../../components/NetworkBadge", () => ({ NetworkBadge: () => null }));
function mockScreen(name: string) {
  return () => <Text>{name}</Text>;
}
jest.mock("../../screens/HomeScreen", () => ({ HomeScreen: mockScreen("home page") }));
jest.mock("../../screens/ActivityScreen", () => ({ ActivityScreen: mockScreen("activity page") }));
jest.mock("../../screens/AppsScreen", () => ({ AppsScreen: mockScreen("apps page") }));
jest.mock("../../components/AppRequests", () => ({ AppRequests: mockScreen("app requests") }));
jest.mock("../../screens/PrivatePaymentsScreen", () => ({ PrivatePaymentsScreen: () => null }));
jest.mock("../../screens/LockScreen", () => ({ LockScreen: mockScreen("lock page") }));

import App from "../../../App";

it("asks about apps from any page as soon as the wallet is unlocked", async () => {
  mockUnlocked = true;
  const app = await render(<App />);

  expect(app.getByText("home page")).toBeTruthy();
  // On the page itself: iOS shows no dialog that belongs to a page in the background.
  expect(app.getByText("app requests")).toBeTruthy();
  expect(app.queryByText("activity page", { includeHiddenElements: true })).toBeNull();
});

it("notices a link from an app while the wallet is locked", async () => {
  mockWatch.mockClear();
  mockUnlocked = false;
  const app = await render(<App />);

  expect(app.getByText("lock page")).toBeTruthy();
  expect(app.queryByText("app requests")).toBeNull();
  expect(mockWatch).toHaveBeenCalledTimes(1);
});
