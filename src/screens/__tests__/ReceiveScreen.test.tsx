import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { TransportError } from "@xian-tech/client";
import { ReceiveScreen } from "../ReceiveScreen";
const publicKey = "f".repeat(64), mockReceive = jest.fn(), mockState = { unlocked: true, rpcUrl: "http://localhost", activeNetworkId: "local", publicKey };
const mockController = { accountSecurity: (...args: unknown[]) => mockReceive(...args) };
let mockProfile: object | null = null;
let mockNetworkStatus = "ready";
const mockShowToast = jest.fn();
jest.mock("../../lib/wallet-context", () => ({ useWallet: () => ({ state: mockState, accountProfile: mockProfile, networkStatus: mockNetworkStatus, showToast: mockShowToast, controller: mockController }) }));
jest.mock("@react-navigation/native", () => ({ ...jest.requireActual("@react-navigation/native"), useFocusEffect: (f: () => void) => require("react").useEffect(f, [f]) }));
jest.mock("react-native-qrcode-svg", () => () => null);
beforeEach(() => { mockNetworkStatus = "ready"; mockShowToast.mockClear(); });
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
const UNCHECKED = /is not checked/;
it("shows the address without a node, and says that it is not checked", async () => {
  mockReceive.mockRejectedValue(new TransportError("Network request failed"));
  const copy = jest.spyOn(Clipboard, "setStringAsync").mockResolvedValue(true);
  const s = await render(<ReceiveScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
  expect(await s.findByText(UNCHECKED)).toBeTruthy();
  await fireEvent.press(s.getByText("Copy address"));
  expect(copy).toHaveBeenCalledWith(publicKey);
  expect(mockShowToast).toHaveBeenCalledWith("Address copied.", "success");
});
it("does not wait for a node that is known not to answer, and checks once it does", async () => {
  mockReceive.mockReturnValue(new Promise(() => undefined));
  mockNetworkStatus = "unreachable";
  const page = () => <ReceiveScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />;
  const s = await render(page());
  expect(s.getByText(UNCHECKED)).toBeTruthy();
  mockReceive.mockResolvedValue(publicKey);
  mockNetworkStatus = "ready";
  await s.rerender(page());
  expect(await s.findByText("Copy address")).toBeTruthy();
  expect(s.queryByText(UNCHECKED)).toBeNull();
});
it("copies a checked address although the node has gone since", async () => {
  mockReceive.mockResolvedValueOnce(publicKey).mockRejectedValue(new TransportError("Network request failed"));
  const copy = jest.spyOn(Clipboard, "setStringAsync").mockClear();
  const s = await render(<ReceiveScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
  await fireEvent.press(await s.findByText("Copy address"));
  expect(copy).toHaveBeenCalledWith(publicKey);
});
it("copies nothing once the node refuses the address", async () => {
  mockReceive.mockResolvedValueOnce(publicKey).mockRejectedValue(Error("Account not enrolled"));
  const copy = jest.spyOn(Clipboard, "setStringAsync").mockClear();
  const s = await render(<ReceiveScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
  await fireEvent.press(await s.findByText("Copy address"));
  expect(copy).not.toHaveBeenCalled();
  expect(mockShowToast).toHaveBeenCalledWith("Account not enrolled", "danger");
});
