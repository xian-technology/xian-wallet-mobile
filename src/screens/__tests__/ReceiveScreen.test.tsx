import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { ReceiveScreen } from "../ReceiveScreen";
const publicKey = "f".repeat(64), mockReceive = jest.fn(), mockState = { unlocked: true, rpcUrl: "http://localhost", activeNetworkId: "local", publicKey };
const mockController = { accountSecurity: (...args: unknown[]) => mockReceive(...args) };
let mockProfile: object | null = null;
jest.mock("../../lib/wallet-context", () => ({ useWallet: () => ({ state: mockState, accountProfile: mockProfile, showToast: jest.fn(), controller: mockController }) }));
jest.mock("@react-navigation/native", () => ({ ...jest.requireActual("@react-navigation/native"), useFocusEffect: (f: () => void) => require("react").useEffect(f, [f]) }));
jest.mock("react-native-qrcode-svg", () => () => null);
it("preserves the approved public address and opens a separate private receive route", async () => {
  mockReceive.mockResolvedValue(publicKey); const navigate = jest.fn();
  const s = await render(<ReceiveScreen navigation={{ navigate } as never} route={{} as never} />);
  expect(await s.findByText("Copy address")).toBeTruthy();
  expect(mockReceive).toHaveBeenCalledWith({ action: "receive" });
  await fireEvent.press(s.getByText("Receive privately"));
  expect(navigate).toHaveBeenCalledWith("PrivatePayments", { section: "receive" });
});
it("leads to the names, and shows the one others can pay by", async () => {
  mockReceive.mockResolvedValue(publicKey); const navigate = jest.fn();
  const s = await render(<ReceiveScreen navigation={{ navigate } as never} route={{} as never} />);
  await fireEvent.press(await s.findByText("Get paid by name"));
  expect(navigate).toHaveBeenCalledWith("Names");
  mockProfile = { account: publicKey, name: "alice", image: null };
  await s.rerender(<ReceiveScreen navigation={{ navigate } as never} route={{} as never} />);
  expect(await s.findByText("alice")).toBeTruthy();
  mockProfile = null;
});
it("offers private setup after a failed public-address check without revealing any public address", async () => {
  mockReceive.mockRejectedValue(Error("Account not enrolled"));
  const s = await render(<ReceiveScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
  await s.findByText("Account not enrolled"); expect(s.queryByText("Copy address")).toBeNull();
  expect(s.getByText("Receive privately")).toBeTruthy();
  expect(s.queryByText("Get paid by name")).toBeNull();
});
