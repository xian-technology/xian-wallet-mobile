import { beforeEach, describe, expect, it, jest } from "@jest/globals";

import type {
  StoredBiometricSessionKey,
  StoredUnlockedSession,
  StoredWalletState
} from "../storage";

const VALID_PRIVATE_KEY = "11".repeat(32);
const VALID_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const SHIELDED_STATE_SNAPSHOT = JSON.stringify({
  asset_id: "con_private",
  owner_secret: "0x" + "22".repeat(32),
  viewing_private_key: "33".repeat(32),
  notes: [],
  commitments: [],
  last_scanned_index: 0
});

let mockStoredState: StoredWalletState | null = null;
let mockStoredSession: StoredUnlockedSession | null = null;
let mockStoredBiometricSession: StoredBiometricSessionKey | null = null;

jest.mock("../storage", () => {
  const mockStore = {
    loadState: jest.fn(async () => mockStoredState),
    saveState: jest.fn(async (state: StoredWalletState) => {
      mockStoredState = state;
    }),
    replaceState: jest.fn(async (state: StoredWalletState) => { mockStoredState = state; }),
    replaceStateIfUnchanged: jest.fn(async (expected: StoredWalletState, next: StoredWalletState) => {
      if (JSON.stringify(mockStoredState) !== JSON.stringify(expected)) return false;
      mockStoredState = next;
      return true;
    }),
    clearState: jest.fn(async () => {
      mockStoredState = null;
    }),
    loadUnlockedSession: jest.fn(async () => mockStoredSession),
    saveUnlockedSession: jest.fn(async (session: StoredUnlockedSession) => {
      mockStoredSession = session;
    }),
    clearUnlockedSession: jest.fn(async () => {
      mockStoredSession = null;
    }),
    isBiometricUnlockEnabled: jest.fn(async () => mockStoredBiometricSession != null),
    loadBiometricSessionKey: jest.fn(async () => mockStoredBiometricSession),
    saveBiometricSessionKey: jest.fn(async (session: StoredBiometricSessionKey) => {
      mockStoredBiometricSession = session;
    }),
    clearBiometricSessionKey: jest.fn(async () => {
      mockStoredBiometricSession = null;
    })
  };

  return {
    __esModule: true,
    createMobileStore: jest.fn(() => mockStore),
    __mockStore: mockStore
  };
});

jest.mock("@scure/bip39", () => ({
  generateMnemonic: jest.fn(
    () =>
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
  ),
  mnemonicToSeed: jest.fn(
    async (mnemonic: string) =>
      new Uint8Array(
        require("node:crypto").pbkdf2Sync(
          Buffer.from(mnemonic, "utf8"),
          Buffer.from("mnemonic", "utf8"),
          2048,
          64,
          "sha512"
        )
      )
  ),
  validateMnemonic: jest.fn(
    (mnemonic: string) =>
      mnemonic ===
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
  )
}));

jest.mock(
  "@scure/bip39/wordlists/english.js",
  () => ({
    wordlist: []
  }),
  { virtual: true }
);

jest.mock("../crypto-polyfill", () => ({
  sha256Digest: (data: Uint8Array) =>
    new Uint8Array(require("node:crypto").createHash("sha256").update(Buffer.from(data)).digest()),
  pbkdf2DeriveKey: async (password: Uint8Array, salt: Uint8Array, iterations: number) =>
    new Uint8Array(
      require("node:crypto").pbkdf2Sync(
        Buffer.from(password),
        Buffer.from(salt),
        iterations,
        32,
        "sha256"
      )
    ),
  aesGcmEncrypt: (key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array) => {
    const { createCipheriv } = require("node:crypto");
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(key), Buffer.from(iv));
    const encrypted = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
    const tag = cipher.getAuthTag();
    return new Uint8Array(Buffer.concat([encrypted, tag]));
  },
  aesGcmDecrypt: (key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array) => {
    const { createDecipheriv } = require("node:crypto");
    const payload = Buffer.from(ciphertext);
    const encrypted = payload.subarray(0, payload.length - 16);
    const tag = payload.subarray(payload.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key), Buffer.from(iv));
    decipher.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([decipher.update(encrypted), decipher.final()]));
  }
}));

jest.mock("@xian-tech/client", () => {
  const sdk = jest.requireActual<typeof import("@xian-tech/client")>("@xian-tech/client");
  return { ...sdk, parseAccountVault: jest.fn(sdk.parseAccountVault) };
});

import { XianClient, accountBackupFromMaster, encryptAccountBackup, importAccountMaster, MasterAccountTransitionDraft, parseAccountVault, verifyAccountAuthorization } from "@xian-tech/client";
import {
  createWalletController,
  loadUnlockedWalletMaterial,
  signWalletTransaction
} from "../wallet-controller";

describe("mobile hybrid custody with real SDK cryptography", () => {
  it("answers a second look at the receive address while the first still waits for the node", async () => {
    mockStoredState = null;
    mockStoredSession = null;
    jest.spyOn(XianClient.prototype, "getState").mockResolvedValue(null);
    const chain = jest.spyOn(XianClient.prototype, "getChainId").mockResolvedValue("local-test");
    const controller = createWalletController();
    await controller.createWallet({ password: "wallet-password", privateKey: VALID_PRIVATE_KEY });
    const { publicKey } = mockStoredState!;
    let nodeIsBack = (_chainId: string) => {};
    const nodeIsAsked = new Promise<void>((asked) => {
      chain.mockImplementationOnce(() => new Promise((resolve) => { nodeIsBack = resolve; asked(); }));
    });
    const first = controller.accountSecurity({ action: "receive" });
    const second = controller.accountSecurity({ action: "receive" }).catch((error: Error) => error.message);
    await nodeIsAsked;
    nodeIsBack("local-test");
    await expect(Promise.all([first, second])).resolves.toEqual([publicKey, publicKey]);

    // Everything else is still refused while one of its kind runs.
    const status = controller.accountSecurity({ action: "status" });
    await expect(controller.accountSecurity({ action: "submit" })).rejects.toThrow("account operation in progress");
    await status;
  });

  it("restores a fresh account, preserves its identity through backup, and signs hybrid transactions", async () => {
    mockStoredState = null;
    mockStoredSession = null;
    let record: unknown = null;
    jest.spyOn(XianClient.prototype, "getChainId").mockResolvedValue("local-test");
    jest.spyOn(XianClient.prototype, "getNonce").mockResolvedValue(0);
    jest
      .spyOn(XianClient.prototype, "getState")
      .mockImplementation(async (_, variable) =>
        variable === "policy" ? { version: 1, enrollment_open: true, transition_chi: 1000 } : record
      );
    const broadcast = jest
      .spyOn(XianClient.prototype, "broadcastTx")
      .mockImplementation(async (tx) => {
        expect(mockStoredState!.encryptedAccountVault).toBeTruthy();
        record = tx.payload.kwargs.record;
        return {
          submitted: true,
          admission: "accepted",
          finalized: false,
          mode: "checktx",
          nonce: tx.payload.nonce,
          chiSupplied: tx.payload.chi_supplied,
          response: {}
        };
      });
    const controller = createWalletController();
    await controller.createWallet({ password: "wallet-password", privateKey: VALID_PRIVATE_KEY });
    const sender = mockStoredState!.publicKey,
      password = "encrypted-master-test";
    await controller.accountSecurity({ action: "begin", operation: "enroll" });
    await expect(controller.accountSecurity({ action: "export" })).rejects.toThrow(/password/i);
    const active = (await controller.accountSecurity({
      action: "export",
      role: "active",
      password
    })) as string;
    expect(JSON.parse(active).kind).toBe("xian-account-master-encrypted");
    const clearMaster = JSON.stringify(await importAccountMaster(active, password));
    await expect(controller.accountSecurity({ action: "verify", file: clearMaster, password })).rejects.toThrow();
    await expect(controller.accountSecurity({ action: "restore", file: clearMaster, password })).rejects.toThrow();
    const recovery = active; // One master restores either role.
    await controller.accountSecurity({ action: "verify", role: "active", file: active, password });
    expect(broadcast).not.toHaveBeenCalled();
    await controller.accountSecurity({ action: "submit" });
    expect(mockStoredState!.publicKey).toBe(sender);
    // New device: unrelated seed. The offline recovery file is the only authority.
    mockStoredState = null;
    mockStoredSession = null;
    const fresh = createWalletController();
    await fresh.createWallet({ password: "fresh-password", privateKey: "44".repeat(32) });
    await fresh.enableBiometricUnlock();
    await fresh.accountSecurity({ action: "restore", file: active, password });
    expect(mockStoredState!.publicKey).toBe(sender);
    // Its key opens every account of the wallet, the new one too.
    await fresh.lock();
    await fresh.unlockWithBiometrics();
    expect(await fresh.isUnlocked()).toBe(true);
    await fresh.accountSecurity({
      action: "begin",
      operation: "recover",
      file: recovery,
      password
    });
    const nextActive = (await fresh.accountSecurity({
      action: "export",
      role: "active",
      password
    })) as string;
    await fresh.accountSecurity({ action: "verify", role: "active", file: nextActive, password });
    await fresh.accountSecurity({ action: "submit" });
    await fresh.accountSecurity({ action: "activate", sender });
    expect(mockStoredState!.publicKey).toBe(sender);
    await fresh.lock();
    await fresh.unlock("fresh-password");
    expect((await loadUnlockedWalletMaterial())!.state.publicKey).toBe(sender);
    // Reconcile before locking: the next epoch must not orphan the local identity anchor.
    const currentMaster = await importAccountMaster(nextActive, password);
    await expect(fresh.accountSecurity({ action: "begin", operation: "rotate",
      file: JSON.stringify(currentMaster), password })).rejects.toThrow(/encrypted/);
    const activeOnly = await encryptAccountBackup(accountBackupFromMaster(currentMaster, "active"), password);
    await expect(fresh.accountSecurity({ action: "begin", operation: "rotate", file: activeOnly, password })).rejects.toThrow(/role/);
    await expect(fresh.accountSecurity({ action: "begin", operation: "rotate" })).rejects.toThrow(/recovery/);
    await expect(fresh.accountSecurity({ action: "begin", operation: "rotate", file: recovery, password })).rejects.toThrow(/current/);
    await fresh.accountSecurity({ action: "begin", operation: "rotate", file: nextActive, password });
    const rotatedMaster = await fresh.accountSecurity({ action: "export", password }) as string;
    await fresh.accountSecurity({ action: "verify", file: rotatedMaster, password });
    await fresh.accountSecurity({ action: "submit" });
    const rotation = broadcast.mock.calls.at(-1)![0];
    expect(verifyAccountAuthorization(currentMaster.record.recovery, currentMaster.record.epoch,
      rotation.payload, rotation.metadata.auth!.signature, "authority")).toBe(true);

    await fresh.accountSecurity({ action: "status" });
    await fresh.lock();
    await fresh.unlock("fresh-password");
    expect((await loadUnlockedWalletMaterial())!.state.publicKey).toBe(sender);
    const full = await fresh.exportWallet("full-backup-password");
    expect(full.version).toBe(3);
    const restored = createWalletController();
    await restored.importWalletBackup(full, "full-backup-password");
    await restored.lock();
    await restored.unlock("full-backup-password");
    const material = (await loadUnlockedWalletMaterial())!;
    expect(material.state.publicKey).toBe(sender);
    const tx = await signWalletTransaction(
      new XianClient({ rpcUrl: "http://127.0.0.1:26657" }),
      material.privateKey,
      {
        payload: {
          sender,
          chain_id: "local-test",
          contract: "currency",
          function: "transfer",
          kwargs: { to: "aa".repeat(32), amount: 1 },
          nonce: 2,
          chi_supplied: 10000
        }
      }
    );
    expect(tx.metadata.tx_format).toBe("xian_account_v1");
    expect(tx.payload.sender).toBe(sender);
    expect((await importAccountMaster(nextActive, password)).sender).toBe(sender);
    await restored.accountSecurity({ action: "begin", operation: "rotate", file: rotatedMaster, password });
    for (const role of ["active"] as const) {
      const file = await restored.accountSecurity({ action: "export", role, password }) as string;
      await restored.accountSecurity({ action: "verify", role, file, password });
    }
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    jest.spyOn(XianClient.prototype, "getNonce").mockImplementationOnce(async () => { entered(); await gate; return 3; });
    const callsBefore = broadcast.mock.calls.length;
    const submission = restored.accountSecurity({ action: "submit" });
    const rejected = expect(submission).rejects.toThrow(/locked|changed/);
    await waiting;
    await restored.lock();
    release();
    await rejected;
    expect(broadcast).toHaveBeenCalledTimes(callsBefore);
    await restored.unlock("full-backup-password");
    expect(await restored.accountSecurity({ action: "status" })).toEqual({ sender, status: "active" });
    await restored.accountSecurity({ action: "begin", operation: "rotate", file: rotatedMaster, password });
    let releaseExport!: (file: string) => void, enteredExport!: () => void;
    const exportingStarted = new Promise<void>(resolve => { enteredExport = resolve; });
    const exportSpy = jest.spyOn(MasterAccountTransitionDraft.prototype, "exportMasterBackup").mockImplementation(() => {
      enteredExport(); return new Promise<string>(resolve => { releaseExport = resolve; });
    });
    const exporting = restored.accountSecurity({ action: "export", password });
    const exportRejected = expect(exporting).rejects.toThrow(/locked|changed/);
    await exportingStarted; await restored.lock(); releaseExport("secret backup must not escape");
    await exportRejected; exportSpy.mockRestore();
    await restored.unlock("full-backup-password");
    // An expired session must not export the vault using leftover in-memory keys.
    mockStoredSession!.expiresAt = Date.now() - 1;
    await expect(restored.exportWallet("new-export-password")).rejects.toThrow(/locked/);
    expect(await loadUnlockedWalletMaterial()).toBeNull();
    jest.restoreAllMocks();
  }, 60000);
});

it.each(["http://127.0.0.1:26657", "http://127.0.0.1:36657"])(
  "refuses receive and account creation when %s serves another chain", async rpcUrl => {
    mockStoredState = null;
    mockStoredSession = null;
    jest.spyOn(XianClient.prototype, "getChainId").mockResolvedValue("different-chain");
    jest.spyOn(XianClient.prototype, "getState").mockResolvedValue(null);
    try {
      const controller = createWalletController();
      await controller.createWallet({
        password: "wallet-password", privateKey: VALID_PRIVATE_KEY, rpcUrl, chainId: "expected-chain"
      });
      await expect(controller.accountSecurity({ action: "receive" })).rejects.toThrow(/runs chain different-chain, but the network is set to expected-chain/);
      await expect(controller.accountSecurity({ action: "begin", operation: "create" })).rejects.toThrow(/runs chain different-chain, but the network is set to expected-chain/);
    } finally {
      jest.restoreAllMocks();
    }
  }
);

it("registers a strict native account and restores its durable sender after locking", async () => {
  mockStoredState = null;
  mockStoredSession = null;
  let record: unknown = null;
  jest.spyOn(XianClient.prototype, "getChainId").mockResolvedValue("native-test");
  jest.spyOn(XianClient.prototype, "getNonce").mockResolvedValue(0);
  jest.spyOn(XianClient.prototype, "getState").mockImplementation(async (_, variable) =>
    variable === "policy" ? { version: 2, transition_chi: 1000 } : record);
  jest.spyOn(XianClient.prototype, "broadcastTx").mockImplementation(async tx => {
    expect(tx.payload.function).toBe("create");
    expect(mockStoredState?.encryptedAccountVault).toBeTruthy();
    record = tx.payload.kwargs.record;
    return { submitted: true, admission: "accepted", finalized: false, mode: "checktx",
      nonce: tx.payload.nonce, chiSupplied: tx.payload.chi_supplied, response: {} };
  });
  try {
    const controller = createWalletController();
    await controller.createWallet({ password: "wallet-password", privateKey: VALID_PRIVATE_KEY });
    await expect(controller.accountSecurity({ action: "receive" })).rejects.toThrow(/registered hybrid account/);
    const otherAccountKey = mockStoredState!.encryptedPrivateKey;
    const { sender } = await controller.accountSecurity({ action: "begin", operation: "create" }) as { sender: string };
    expect(sender).toMatch(/^[0-9a-f]{64}$/);
    const password = "master-test-password";
    const file = await controller.accountSecurity({ action: "export", password }) as string;
    await controller.accountSecurity({ action: "verify", password, file });
    await controller.accountSecurity({ action: "submit" });
    await controller.accountSecurity({ action: "activate", sender });
    expect(mockStoredState!.accounts!.map(({ name }) => name)).toEqual(["Account 1", "Hybrid account"]);
    await controller.lock();
    await controller.unlock("wallet-password");
    expect((await loadUnlockedWalletMaterial())?.state.publicKey).toBe(sender);
    const validations = jest.mocked(parseAccountVault);
    validations.mockClear();
    expect((await loadUnlockedWalletMaterial())?.state.publicKey).toBe(sender);
    expect(validations.mock.calls.length).toBe(0);
    await expect(controller.accountSecurity({ action: "receive" })).resolves.toBe(sender);
    const signingKey = mockStoredState!.encryptedPrivateKey;
    mockStoredState!.encryptedPrivateKey = otherAccountKey;
    expect(await loadUnlockedWalletMaterial()).toBeNull();
    mockStoredState!.encryptedPrivateKey = signingKey;
    await controller.unlock("wallet-password");
    validations.mockClear();
    expect((await loadUnlockedWalletMaterial())?.state.publicKey).toBe(sender);
    expect(validations.mock.calls.length).toBe(1);
    const vault = mockStoredState!.encryptedAccountVault!;
    mockStoredState!.encryptedAccountVault = vault.slice(1);
    expect(await loadUnlockedWalletMaterial()).toBeNull();
    expect(mockStoredSession).toBeNull();
    mockStoredState!.encryptedAccountVault = vault;
    await controller.unlock("wallet-password");
    await controller.lock();
    expect(await loadUnlockedWalletMaterial()).toBeNull();
    await controller.unlock("wallet-password");
    const deadline = mockStoredSession!.expiresAt;
    const clock = jest.spyOn(Date, "now");
    const sdk = jest.requireActual<typeof import("@xian-tech/client")>("@xian-tech/client");
    validations.mockImplementationOnce(value => {
      const checked = sdk.parseAccountVault(value);
      clock.mockReturnValue(deadline);
      return checked;
    });
    expect(await loadUnlockedWalletMaterial()).toBeNull();
  } finally {
    jest.restoreAllMocks();
  }
}, 60_000);
