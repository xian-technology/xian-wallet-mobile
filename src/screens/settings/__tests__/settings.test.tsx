import React from "react";
import { Linking } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import * as Picker from "expo-document-picker";
import { SettingsScreen } from "../../SettingsScreen";
import { AccountsScreen } from "../AccountsScreen";
import { AppearanceScreen } from "../AppearanceScreen";
import { AutoLockScreen } from "../AutoLockScreen";
import { BackupScreen } from "../BackupScreen";
import { ContactsScreen } from "../ContactsScreen";
import { CurrencyScreen } from "../CurrencyScreen";
import { NetworkFormScreen, NetworksScreen } from "../NetworksScreen";
import { RemoveWalletScreen } from "../RemoveWalletScreen";
import { PrivateKeyScreen, RecoveryPhraseScreen } from "../SecretScreens";

const mockUseWallet = jest.fn();
const mockGoBack = jest.fn();
const mockBiometrics = jest.fn();
const mockUpdateWalletState = jest.fn();

const mockEndSessions = jest.fn(async () => undefined);
jest.mock("../../../lib/walletconnect", () => ({ endOrphanedSessions: () => mockEndSessions() }));
jest.mock("../../../lib/wallet-context", () => ({ useWallet: () => mockUseWallet() }));
jest.mock("../../../lib/biometrics", () => ({ getBiometricStatus: () => mockBiometrics() }));
jest.mock("../../../lib/storage", () => ({ updateWalletState: (update: unknown) => mockUpdateWalletState(update) }));
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: () => undefined,
  useNavigation: () => ({ goBack: mockGoBack })
}));

const alice = { index: 0, publicKey: "a".repeat(64), name: "Alice" };
const bob = { index: 1, publicKey: "b".repeat(64), name: "Bob" };
const local = { id: "local", name: "Local node", rpcUrl: "http://127.0.0.1:26657", builtin: true };
const team = { id: "team", name: "Team", rpcUrl: "https://rpc.example", chainId: "xian-team-1" };

const controller = {
  switchAccount: jest.fn(async () => undefined),
  renameAccount: jest.fn(async () => undefined),
  removeAccount: jest.fn(async () => undefined),
  addAccount: jest.fn(async () => undefined),
  lock: jest.fn(async () => undefined),
  removeWallet: jest.fn(async () => undefined),
  revealMnemonic: jest.fn(),
  revealPrivateKey: jest.fn(),
  isBiometricUnlockEnabled: jest.fn(async () => false),
  enableBiometricUnlock: jest.fn(async () => undefined),
  disableBiometricUnlock: jest.fn(async () => undefined),
  exportWallet: jest.fn(),
  importWalletBackup: jest.fn(async () => undefined)
};
const refresh = jest.fn(async () => undefined);
const updatePrefs = jest.fn(async () => undefined);
const setAutoLock = jest.fn(async () => undefined);
const setContacts = jest.fn(async () => undefined);
const showToast = jest.fn();
const navigation = { navigate: jest.fn(), goBack: mockGoBack, replace: jest.fn() };
const nav = navigation as never;
const route = (params?: object) => ({ params }) as never;

function wallet(state: object = {}, prefs: object = {}) {
  mockUseWallet.mockReturnValue({
    state: {
      accounts: [alice, bob], activeAccountIndex: 0, seedSource: "mnemonic", contacts: [],
      networkPresets: [local, team], activeNetworkId: "local", activeNetworkName: "Local node",
      dashboardUrl: "http://127.0.0.1:8080/", ...state
    },
    prefs: { theme: "system", phraseUnsaved: false, quickActionsPosition: "top", hideQuickActionLabels: false, autoLockMinutes: 5, fiatCurrency: "USD", ...prefs },
    controller, refresh, updatePrefs, setAutoLock, setContacts, showToast
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBiometrics.mockResolvedValue({ available: true, enrolled: true, label: "Face ID" });
  wallet();
});

describe("the settings root", () => {
  it.each([
    ["Accounts", "Accounts"], ["Names", "Names"], ["Contacts", "Contacts"], ["Recovery phrase", "RecoveryPhrase"], ["Private key", "PrivateKey"],
    ["Encrypted backup", "Backup"], ["Hybrid account keys", "HybridKeys"], ["Networks", "Networks"], ["Appearance", "Appearance"], ["Auto-lock", "AutoLock"], ["Currency", "Currency"],
    ["Remove wallet", "RemoveWallet"]
  ])("leads from %s to its own page", async (row, page) => {
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    await fireEvent.press(screen.getByText(row));
    expect(navigation.navigate).toHaveBeenCalledWith(page);
  });

  it("shows what is set beside each row", async () => {
    wallet({}, { theme: "dark", phraseUnsaved: true });
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    for (const value of ["2", "Local node", "Dark", "Not saved yet", "After 5 minutes", "USD"]) {
      expect(screen.getByText(value)).toBeTruthy();
    }
  });

  it("offers no recovery phrase to a wallet that has none", async () => {
    wallet({ seedSource: "privateKey" }, { phraseUnsaved: true });
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    expect(screen.queryByText("Recovery phrase")).toBeNull();
    expect(screen.queryByText("Not saved yet")).toBeNull();
  });

  it("opens the network's explorer, and offers none where there is none", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    await fireEvent.press(screen.getByText("Block explorer"));
    expect(open).toHaveBeenCalledWith("http://127.0.0.1:8080");
    wallet({ dashboardUrl: undefined });
    await screen.rerender(<SettingsScreen navigation={nav} route={route()} />);
    expect(screen.queryByText("Block explorer")).toBeNull();
  });

  it("switches biometric unlock on and off", async () => {
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    const toggle = await screen.findByLabelText("Face ID unlock");
    await fireEvent(toggle, "valueChange", true);
    await waitFor(() => expect(screen.getByLabelText("Face ID unlock").props.value).toBe(true));
    expect(controller.enableBiometricUnlock).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByLabelText("Face ID unlock"), "valueChange", false);
    await waitFor(() => expect(controller.disableBiometricUnlock).toHaveBeenCalledTimes(1));
  });

  it("says why biometric unlock cannot be used", async () => {
    mockBiometrics.mockResolvedValue({ available: false, enrolled: false, label: "Face ID", reason: "Set up Face ID first." });
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    expect(await screen.findByText("Set up Face ID first.")).toBeTruthy();
    expect(screen.getByLabelText("Face ID unlock").props.disabled).toBe(true);
  });

  it("locks the wallet", async () => {
    const screen = await render(<SettingsScreen navigation={nav} route={route()} />);
    await fireEvent.press(screen.getByText("Lock wallet"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(controller.lock).toHaveBeenCalledTimes(1);
  });
});

describe("accounts", () => {
  it("switches to another account, not to the active one", async () => {
    const screen = await render(<AccountsScreen />);
    await fireEvent.press(screen.getByText("Alice"));
    expect(controller.switchAccount).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Bob"));
    await waitFor(() => expect(controller.switchAccount).toHaveBeenCalledWith(1));
  });

  it("renames, adds and removes, but never removes the first account", async () => {
    const screen = await render(<AccountsScreen />);
    await fireEvent.press(screen.getByLabelText("Rename Bob"));
    await fireEvent.changeText(screen.getByLabelText("Name"), "  Savings ");
    await fireEvent.press(screen.getByText("Save"));
    await waitFor(() => expect(controller.renameAccount).toHaveBeenCalledWith(1, "Savings"));
    await fireEvent.press(screen.getByText("Add account"));
    await waitFor(() => expect(controller.addAccount).toHaveBeenCalled());
    expect(screen.queryByLabelText("Remove Alice")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Remove Bob"));
    expect(controller.removeAccount).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Remove"));
    await waitFor(() => expect(controller.removeAccount).toHaveBeenCalledWith(1));
  });

  it("adds no account to a wallet made from one key", async () => {
    wallet({ seedSource: "privateKey", accounts: [alice] });
    const screen = await render(<AccountsScreen />);
    expect(screen.queryByText("Add account")).toBeNull();
  });
});

describe("secrets", () => {
  it("shows the recovery phrase for the right password only, and remembers it as saved when told", async () => {
    controller.revealMnemonic.mockRejectedValueOnce(new Error("bad")).mockResolvedValueOnce("alpha beta gamma");
    const screen = await render(<RecoveryPhraseScreen />);
    await fireEvent.changeText(screen.getByLabelText("Password"), "wrong");
    await fireEvent.press(screen.getByText("Show recovery phrase"));
    expect(await screen.findByText("That password is not right.")).toBeTruthy();
    expect(screen.getByLabelText("Password").props.value).toBe("");
    await fireEvent.changeText(screen.getByLabelText("Password"), "right");
    await fireEvent.press(screen.getByText("Show recovery phrase"));
    expect(await screen.findByText("beta")).toBeTruthy();
    expect(updatePrefs).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("I saved it"));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(updatePrefs).toHaveBeenCalledWith({ phraseUnsaved: false });
  });

  it("warns about the clipboard when the private key is copied", async () => {
    controller.revealPrivateKey.mockResolvedValueOnce("11".repeat(32));
    const screen = await render(<PrivateKeyScreen />);
    await fireEvent.changeText(screen.getByLabelText("Password"), "right");
    await fireEvent.press(screen.getByText("Show private key"));
    expect(await screen.findByText("11".repeat(32))).toBeTruthy();
    await fireEvent.press(screen.getByText("Copy"));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("11".repeat(32));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Copied. Other apps can read the clipboard.", "warning"));
    await fireEvent.press(screen.getByText("Done"));
    expect(updatePrefs).not.toHaveBeenCalled();
  });
});

describe("backup", () => {
  const backup = {
    version: 2, kind: "xian-wallet-backup", ciphertext: "ciphertext",
    encryption: { algorithm: "AES-256-GCM", kdf: "PBKDF2-SHA256", iterations: 600_000, salt: "salt", iv: "iv" }
  };

  it("exports with a password of its own", async () => {
    controller.exportWallet.mockResolvedValueOnce(backup);
    const screen = await render(<BackupScreen />);
    const exportWith = async (password: string, repeated: string) => {
      await fireEvent.changeText(screen.getByLabelText("Backup password"), password);
      await fireEvent.changeText(screen.getByLabelText("Repeat it"), repeated);
      await fireEvent.press(screen.getByText("Export backup"));
    };
    await exportWith("file-pass", "file-pass");
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("Use at least 12 characters for the password.", "danger"));
    await exportWith("long file-pass", "long file-pas");
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("The passwords do not match.", "danger"));
    expect(controller.exportWallet).not.toHaveBeenCalled();
    await exportWith("long file-pass", "long file-pass");
    await fireEvent.press(await screen.findByText("Copy"));
    expect(controller.exportWallet).toHaveBeenCalledWith("long file-pass");
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(JSON.stringify(backup, null, 2));
  });

  it("replaces the wallet only after a second yes", async () => {
    const screen = await render(<BackupScreen />);
    await fireEvent.press(screen.getByText("Paste the contents instead"));
    await fireEvent.changeText(screen.getByLabelText("Backup contents"), JSON.stringify(backup));
    await fireEvent.changeText(screen.getByLabelText("Password of that backup"), "file-pass");
    await fireEvent.press(screen.getByText("Import backup"));
    expect(controller.importWalletBackup).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Replace"));
    await waitFor(() => expect(controller.importWalletBackup).toHaveBeenCalledWith(backup, "file-pass"));
    expect(updatePrefs).toHaveBeenCalledWith({ phraseUnsaved: false });
    // Sites were connected to the accounts that are gone.
    await waitFor(() => expect(mockEndSessions).toHaveBeenCalledTimes(1));
  });

  it("refuses a file that is no backup", async () => {
    jest.mocked(Picker.getDocumentAsync).mockResolvedValueOnce({
      canceled: false, assets: [{ uri: "file://other.json", name: "other.json", lastModified: 0 }]
    });
    const screen = await render(<BackupScreen />);
    await fireEvent.press(screen.getByText("Choose backup file"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.any(String), "danger"));
    expect(screen.getByText("Choose backup file")).toBeTruthy();
  });
});

describe("contacts", () => {
  it("asks before it saves what is no Xian address", async () => {
    const screen = await render(<ContactsScreen />);
    const enter = async (address: string) => {
      await fireEvent.changeText(screen.getByLabelText("Name"), "Dave");
      await fireEvent.changeText(screen.getByLabelText("Address"), address);
      await fireEvent.press(screen.getByText("Save contact"));
    };
    await enter("abc");
    await fireEvent.press(screen.getByText("Cancel"));
    expect(setContacts).not.toHaveBeenCalled();
    await enter("abc");
    await fireEvent.press(screen.getByText("Save anyway"));
    await waitFor(() => expect(setContacts).toHaveBeenCalledWith([expect.objectContaining({ address: "abc" })]));
    // One written in capitals is one, and is kept the way the network writes it.
    await enter("AB".repeat(32));
    await waitFor(() => expect(setContacts).toHaveBeenLastCalledWith([expect.objectContaining({ address: "ab".repeat(32) })]));
  });

  it("adds a trimmed contact and removes one after a yes", async () => {
    const carol = { id: "c", name: "Carol", address: "c".repeat(64) };
    wallet({ contacts: [carol] });
    const screen = await render(<ContactsScreen />);
    await fireEvent.changeText(screen.getByLabelText("Name"), " Dave ");
    await fireEvent.changeText(screen.getByLabelText("Address"), ` ${"d".repeat(64)} `);
    await fireEvent.press(screen.getByText("Save contact"));
    await waitFor(() => expect(setContacts).toHaveBeenCalledWith([carol, { id: expect.any(String), name: "Dave", address: "d".repeat(64) }]));
    await fireEvent.press(screen.getByLabelText("Remove Carol"));
    await fireEvent.press(screen.getByText("Remove"));
    await waitFor(() => expect(setContacts).toHaveBeenLastCalledWith([]));
  });
});

describe("networks", () => {
  const stored = { networkPresets: [local, team], activeNetworkId: "local", rpcUrl: local.rpcUrl };
  const savedState = () => mockUpdateWalletState.mock.calls.at(-1)![0](stored);

  it("switches to the network that is pressed", async () => {
    const screen = await render(<NetworksScreen navigation={nav} route={route()} />);
    await fireEvent.press(screen.getByText("Team"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(savedState()).toMatchObject({ activeNetworkId: "team", rpcUrl: "https://rpc.example" });
    await fireEvent.press(screen.getByLabelText("Edit Team"));
    expect(navigation.navigate).toHaveBeenCalledWith("NetworkForm", { id: "team" });
  });

  it("refuses a public HTTP node until the user allows it", async () => {
    const screen = await render(<NetworkFormScreen navigation={nav} route={route()} />);
    await fireEvent.press(screen.getByText("Save"));
    expect(screen.getByText("A network needs a name and an RPC URL.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Name"), "Office");
    await fireEvent.changeText(screen.getByLabelText("RPC URL"), "http://rpc.example");
    await fireEvent.press(screen.getByText("Save"));
    expect(mockUpdateWalletState).not.toHaveBeenCalled();
    await fireEvent(screen.getByLabelText("Allow HTTP data transfers"), "valueChange", true);
    await fireEvent.press(screen.getByText("Save"));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(savedState()).toMatchObject({ rpcUrl: "http://rpc.example" });
  });

  it("keeps the dollar token of a network, and forgets one that is cleared", async () => {
    const saved = () => mockUpdateWalletState.mock.calls.at(-1)![0]({ activeNetworkId: "local", networkPresets: [local, { ...team, dollarToken: "con_old" }] })
      .networkPresets.find(({ id }: { id: string }) => id === "team").dollarToken;
    wallet({ networkPresets: [local, { ...team, dollarToken: "con_old" }] });
    const screen = await render(<NetworkFormScreen navigation={nav} route={route({ id: "team" })} />);
    await fireEvent.changeText(screen.getByLabelText("Dollar token"), " con_usd ");
    await fireEvent.press(screen.getByText("Save"));
    expect(saved()).toBe("con_usd");
    await fireEvent.changeText(screen.getByLabelText("Dollar token"), "");
    await fireEvent.press(screen.getByText("Save"));
    expect(saved()).toBeUndefined();
  });

  it("deletes a network of the user's own, never a built-in one", async () => {
    const own = await render(<NetworkFormScreen navigation={nav} route={route({ id: "team" })} />);
    await fireEvent.press(own.getByText("Delete network"));
    await fireEvent.press(own.getByText("Delete"));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(savedState().networkPresets).toEqual([local]);
    const builtin = await render(<NetworkFormScreen navigation={nav} route={route({ id: "local" })} />);
    expect(builtin.queryByText("Delete network")).toBeNull();
  });
});

it("changes the look at once", async () => {
  const screen = await render(<AppearanceScreen />);
  await fireEvent.press(screen.getByText("Dark"));
  await fireEvent(screen.getByLabelText("Actions at the bottom"), "valueChange", true);
  await fireEvent(screen.getByLabelText("Action labels"), "valueChange", false);
  expect(updatePrefs.mock.calls).toEqual([[{ theme: "dark" }], [{ quickActionsPosition: "bottom" }], [{ hideQuickActionLabels: true }]]);
});

it("sets when the wallet locks itself, and says what never means", async () => {
  const screen = await render(<AutoLockScreen />);
  await fireEvent.press(screen.getByText("After 1 hour"));
  await fireEvent.press(screen.getByText("Never"));
  expect(setAutoLock.mock.calls).toEqual([[60], [null]]);
  expect(screen.queryByText(/anyone who can open your phone/i)).toBeNull();
  wallet({}, { autoLockMinutes: null });
  await screen.rerender(<AutoLockScreen />);
  expect(screen.getByText(/anyone who can open your phone/i)).toBeTruthy();
});

it("sets the currency of the balance", async () => {
  const screen = await render(<CurrencyScreen />);
  await fireEvent.press(screen.getByText("Euro"));
  expect(updatePrefs).toHaveBeenCalledWith({ fiatCurrency: "EUR" });
});

it("reminds of an unsaved phrase before the wallet is removed", async () => {
  wallet({}, { phraseUnsaved: true });
  const screen = await render(<RemoveWalletScreen navigation={nav} route={route()} />);
  // The phrase knows neither: importing it alone left both behind.
  expect(screen.getByText(/except for hybrid accounts and private XIAN/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Save it now"));
  expect(navigation.replace).toHaveBeenCalledWith("RecoveryPhrase");
  expect(controller.removeWallet).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Remove wallet"));
  await waitFor(() => expect(controller.removeWallet).toHaveBeenCalledTimes(1));
  expect(mockEndSessions).toHaveBeenCalledTimes(1);
});
