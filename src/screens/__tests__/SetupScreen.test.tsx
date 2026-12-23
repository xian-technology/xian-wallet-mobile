import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";

const mockUseWallet = jest.fn() as jest.Mock;

jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => mockUseWallet()
}));

import { SetupScreen } from "../SetupScreen";

describe("SetupScreen", () => {
  const mockCreateWallet = jest.fn() as jest.Mock;
  const mockImportWalletBackup = jest.fn() as jest.Mock;
  const mockRefresh = jest.fn(async () => undefined) as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    (FileSystem as unknown as { __clearFileText: () => void }).__clearFileText();
    mockUseWallet.mockReturnValue({
      refresh: mockRefresh,
      controller: {
        createWallet: mockCreateWallet,
        importWalletBackup: mockImportWalletBackup
      }
    });
  });

  it("keeps the wallet form full width within the screen padding", async () => {
    const screen = await render(<SetupScreen />);

    expect(screen.getByTestId("setup-form")).toHaveStyle({
      width: "100%",
      maxWidth: 520,
      alignSelf: "center",
    });
  });

  it("shows the generated seed and lets the user copy it", async () => {
    const mnemonic = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu";
    mockCreateWallet.mockImplementation(async () => ({ mnemonic }));

    const screen = await render(<SetupScreen />);
    await fireEvent.changeText(screen.getByPlaceholderText("At least 12 characters"), "secret password");
    await fireEvent.changeText(screen.getByPlaceholderText("Confirm password"), "secret password");
    await fireEvent.press(screen.getByText("Create Wallet"));

    await waitFor(() => expect(screen.getByText("Recovery Seed")).toBeTruthy());
    expect(mockRefresh).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(mnemonic));

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(mnemonic);

    await fireEvent.press(screen.getByText("I've saved my seed"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it.each(["Create Wallet", "Import from Key"])("%s refuses a password below 12 characters", async (action) => {
    mockCreateWallet.mockImplementation(async () => ({}));
    const screen = await render(<SetupScreen />);
    if (action === "Import from Key") await fireEvent.press(screen.getByText("Key"));
    const type = async (password: string) => {
      await fireEvent.changeText(screen.getByPlaceholderText("At least 12 characters"), password);
      const confirmation = screen.queryByPlaceholderText("Confirm password");
      if (confirmation) await fireEvent.changeText(confirmation, password);
      await fireEvent.press(screen.getByText(action));
    };

    await type("12345678901");
    expect(screen.getByText("Password must be at least 12 characters.")).toBeTruthy();
    expect(mockCreateWallet).not.toHaveBeenCalled();
    await type("123456789012");
    await waitFor(() => expect(mockCreateWallet).toHaveBeenCalledTimes(1));
  });

  it("restores a backup that has an older, shorter password", async () => {
    mockImportWalletBackup.mockImplementation(async () => undefined);
    const backup = {
      version: 2,
      kind: "xian-wallet-backup",
      encryption: {
        algorithm: "AES-256-GCM", kdf: "PBKDF2-SHA256", iterations: 600_000, salt: "salt", iv: "iv",
      },
      ciphertext: "ciphertext",
    };
    const screen = await render(<SetupScreen />);
    await fireEvent.press(screen.getByText("Backup"));
    await fireEvent.changeText(screen.getByPlaceholderText("Backup password"), "secret");
    await fireEvent.changeText(
      screen.getByPlaceholderText("Paste encrypted backup JSON"), JSON.stringify(backup)
    );
    await fireEvent.press(screen.getByText("Import Backup"));
    await waitFor(() => expect(mockImportWalletBackup).toHaveBeenCalledWith(backup, "secret"));
  });

  it.each([
    ["Seed", "Enter your 12 or 24 word seed phrase"],
    ["Key", "64-character hex key"],
  ])("keeps the typed %s from the keyboard's suggestions and autofill", async (mode, placeholder) => {
    const screen = await render(<SetupScreen />);
    await fireEvent.press(screen.getByText(mode));
    expect(screen.getByPlaceholderText(placeholder).props).toMatchObject({
      autoCapitalize: "none", autoComplete: "off", autoCorrect: false, spellCheck: false,
    });
  });

  it("passes key imports through to the controller", async () => {
    mockCreateWallet.mockImplementation(async () => ({}));

    const screen = await render(<SetupScreen />);
    await fireEvent.press(screen.getByText("Key"));
    await fireEvent.changeText(screen.getByPlaceholderText("At least 12 characters"), "secret password");
    await fireEvent.changeText(
      screen.getByPlaceholderText("64-character hex key"),
      "11".repeat(32)
    );
    await fireEvent.press(screen.getByText("Import from Key"));

    await waitFor(() =>
      expect(mockCreateWallet).toHaveBeenCalledWith({
        password: "secret password",
        privateKey: "11".repeat(32),
        networkName: "Local node",
        chainId: undefined,
        rpcUrl: "http://127.0.0.1:26657",
        dashboardUrl: "http://127.0.0.1:8080",
        allowInsecureHttp: false,
      })
    );
  });

  it("imports a backup JSON file from setup", async () => {
    const backup = {
      version: 2,
      kind: "xian-wallet-backup",
      encryption: {
        algorithm: "AES-256-GCM",
        kdf: "PBKDF2-SHA256",
        iterations: 600_000,
        salt: "salt",
        iv: "iv",
      },
      ciphertext: "ciphertext",
    };
    (
      DocumentPicker.getDocumentAsync as unknown as {
        mockResolvedValueOnce: (value: unknown) => void;
      }
    ).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file://backup.json", name: "backup.json" }],
    });
    (FileSystem as unknown as { __setFileText: (uri: string, text: string) => void })
      .__setFileText("file://backup.json", JSON.stringify(backup));
    mockImportWalletBackup.mockImplementation(async () => undefined);

    const screen = await render(<SetupScreen />);
    await fireEvent.press(screen.getByText("Backup"));
    await fireEvent.changeText(screen.getByPlaceholderText("Backup password"), "backup-pass");
    await fireEvent.press(screen.getByText("Import File"));

    await waitFor(() => expect(screen.getByText("Loaded backup.json.")).toBeTruthy());
    await fireEvent.press(screen.getByText("Import Backup"));

    await waitFor(() =>
      expect(mockImportWalletBackup).toHaveBeenCalledWith(backup, "backup-pass")
    );
    expect(mockRefresh).toHaveBeenCalled();
  });
});
