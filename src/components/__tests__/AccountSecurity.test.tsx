import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as Picker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { AccountSecurity } from "../AccountSecurity";

const cache = "file:///cache/DocumentPicker/";
const mockAccountSecurity = jest.fn();
const mockDelete = jest.fn();
const mockRead = jest.fn();
let mockSize = 100;
jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => ({ state: { publicKey: "account" }, refresh: jest.fn(), controller: { accountSecurity: mockAccountSecurity } })
}));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  File: class {
    uri: string;
    constructor(path: string | { uri: string }, name?: string) {
      this.uri = typeof path === "string" ? path : path.uri + name;
    }
    create() {}
    write() {}
    get size() { return mockSize; }
    exists = true;
    text = mockRead;
    delete() { mockDelete(this.uri); }
  }
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockSize = 100;
  mockAccountSecurity.mockResolvedValue({ sender: "account" });
  mockRead.mockResolvedValue("encrypted master");
});

it.each([
  ["success", cache + "master.json", true],
  ["size", cache + "master.json", true],
  ["read error", cache + "master.json", true],
  ["invalid backup", cache + "master.json", true],
  ["success", "content://provider/master.json", false],
  ["success", "file:///documents/master.json", false],
] as const)("handles %s for %s and cleans only its own copy", async (outcome, uri, owned) => {
  if (outcome === "size") mockSize = 100001;
  if (outcome === "read error") mockRead.mockRejectedValueOnce(Error("read failed"));
  if (outcome === "invalid backup") mockAccountSecurity.mockRejectedValueOnce(Error("invalid backup"));
  jest.mocked(Picker.getDocumentAsync).mockResolvedValueOnce({
    canceled: false, assets: [{ uri, name: "master.json", lastModified: 0, size: mockSize }]
  });
  const screen = await render(<AccountSecurity />);
  await fireEvent.press(screen.getByText("Restore master backup"));
  await waitFor(() => {
    expect(screen.getByText(outcome === "size" ? "Backup exceeds 100 KB." :
      outcome === "read error" ? "read failed" : outcome === "invalid backup" ? "invalid backup" : "Backup step complete.")).toBeTruthy();
  });
  if (owned) expect(mockDelete).toHaveBeenCalledWith(uri);
  else expect(mockDelete).not.toHaveBeenCalled();
});


it.each([false, true])("removes its temporary master export after sharing (failed=%s)", async (failed) => {
  mockAccountSecurity.mockResolvedValueOnce("encrypted master");
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValueOnce(true);
  if (failed) jest.mocked(Sharing.shareAsync).mockRejectedValueOnce(Error("share failed"));
  else jest.mocked(Sharing.shareAsync).mockResolvedValueOnce(undefined);
  const screen = await render(<AccountSecurity />);
  await fireEvent.press(screen.getByText("Save master backup"));
  await screen.findByText(failed ? "share failed" : "Save the file, then reopen and verify it below.");
  const [uri] = jest.mocked(Sharing.shareAsync).mock.calls[0]!;
  expect(uri).toMatch(/^file:\/\/\/cache\/xian-account-master-/);
  expect(mockDelete).toHaveBeenCalledWith(uri);
});
