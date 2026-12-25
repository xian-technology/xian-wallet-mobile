import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockAsyncStorage = {
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
};

const mockSecureStore = {
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
};

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: (...args: unknown[]) => mockAsyncStorage.getItem(...args),
    setItem: (...args: unknown[]) => mockAsyncStorage.setItem(...args),
    removeItem: (...args: unknown[]) => mockAsyncStorage.removeItem(...args),
  },
  ...mockAsyncStorage,
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: (...args: unknown[]) => mockSecureStore.getItemAsync(...args),
  setItemAsync: (...args: unknown[]) => mockSecureStore.setItemAsync(...args),
  deleteItemAsync: (...args: unknown[]) => mockSecureStore.deleteItemAsync(...args),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
}));
jest.mock(
  "@xian-tech/provider",
  () => ({
    xianDappPoliciesHaveSameScope: (left: any, right: any) => {
      const sameMethods =
        Array.isArray(left.methods) &&
        Array.isArray(right.methods) &&
        left.methods.length === right.methods.length &&
        left.methods.every((method: string) => right.methods.includes(method));
      const leftScope = left.argumentScope === "any" ? "any" : "exact";
      const rightScope = right.argumentScope === "any" ? "any" : "exact";
      return (
        left.origin === right.origin &&
        left.account === right.account &&
        left.chainId === right.chainId &&
        left.contract === right.contract &&
        left.function === right.function &&
        sameMethods &&
        leftScope === rightScope &&
        (leftScope === "any" ||
          JSON.stringify(left.kwargs ?? {}) === JSON.stringify(right.kwargs ?? {}))
      );
    },
  }),
  { virtual: true }
);

import {
  clearWalletState,
  loadWalletState,
  replaceWalletState,
  replaceWalletStateIfUnchanged,
  saveWalletState,
  type StoredWalletState,
  clearUnlockedSession,
  loadDexAvailability,
  loadRememberedNames,
  rememberName,
  loadSentForSite,
  saveSentForSite,
  loadBiometricSessionKey,
  loadUnlockedSession,
  removeTrustedDappPolicy,
  saveDexAvailability,
  saveUnlockedSession,
  touchTrustedDappPolicy,
  updateWalletState,
  upsertTrustedDappPolicy,
} from "../storage";
import type { XianDappPolicy } from "@xian-tech/provider";
import { loadMissingAssetIcons } from "../asset-icons";

describe("wallet state replacement", () => {
  let saved: string | null;
  const initial = { publicKey: "initial" } as StoredWalletState;
  const replacement = { publicKey: "replacement" } as StoredWalletState;

  beforeEach(() => {
    saved = JSON.stringify(initial);
    mockAsyncStorage.getItem.mockImplementation(async () => saved);
    mockAsyncStorage.setItem.mockImplementation(async (...args: unknown[]) => { saved = String(args[1]); });
    mockAsyncStorage.removeItem.mockImplementation(async () => { saved = null; });
  });

  it.each(["save", "clear"])("does not overwrite a preceding %s", async (operation) => {
    const change = operation === "save" ? saveWalletState(replacement) : clearWalletState();
    const migration = replaceWalletStateIfUnchanged(JSON.stringify(initial), initial);
    await change;
    await expect(migration).resolves.toBe(false);
    expect(await loadWalletState()).toEqual(operation === "save" ? replacement : null);
  });

  it("queues removal after an in-flight replacement write", async () => {
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    mockAsyncStorage.setItem.mockImplementationOnce(async (...args: unknown[]) => {
      entered(); await gate; saved = String(args[1]);
    });
    const migration = replaceWalletStateIfUnchanged(JSON.stringify(initial), replacement);
    await waiting;
    const removal = clearWalletState();
    release();
    await expect(migration).resolves.toBe(true);
    await removal;
    expect(await loadWalletState()).toBeNull();
  });

  it("permits retry after a failed write without poisoning the queue", async () => {
    mockAsyncStorage.setItem.mockImplementationOnce(async () => { throw new Error("disk full"); });
    await expect(replaceWalletStateIfUnchanged(JSON.stringify(initial), replacement)).rejects.toThrow("disk full");
    expect(await loadWalletState()).toEqual(initial);
    await expect(replaceWalletStateIfUnchanged(JSON.stringify(initial), replacement)).resolves.toBe(true);
    expect(await loadWalletState()).toEqual(replacement);
  });

  it("rejects a stale settings save after encryption migration", async () => {
    const migrated = { ...initial, walletEncryption: { salt: "new-salt", iterations: 600_000 } } as StoredWalletState;
    await expect(replaceWalletStateIfUnchanged(JSON.stringify(initial), migrated)).resolves.toBe(true);
    await expect(saveWalletState({ ...initial, rpcUrl: "stale-settings" })).rejects.toThrow("wallet changed");
    expect(await loadWalletState()).toEqual(migrated);
    await saveWalletState({ ...migrated, rpcUrl: "fresh-settings" });
    expect((await loadWalletState())!.rpcUrl).toBe("fresh-settings");
  });

  it("rejects a stale save after removal and permits explicit replacement", async () => {
    await clearWalletState();
    await expect(saveWalletState(initial)).rejects.toThrow("wallet changed");
    expect(await loadWalletState()).toBeNull();
    await replaceWalletState(replacement);
    expect(await loadWalletState()).toEqual(replacement);
  });
});

describe("overlapping wallet changes", () => {
  let saved: string | null;
  const rule = { id: "rule", origin: "wc:a", methods: ["xian_sendCall"] } as unknown as XianDappPolicy;
  const wallet = {
    publicKey: "account", activeNetworkId: "local", connectedOrigins: [],
    trustedDappPolicies: [rule], watchedAssets: [{ contract: "currency" }, { contract: "con_gone" }]
  } as unknown as StoredWalletState;

  beforeEach(() => {
    saved = JSON.stringify(wallet);
    mockAsyncStorage.getItem.mockImplementation(async () => saved);
    mockAsyncStorage.setItem.mockImplementation(async (...args: unknown[]) => { saved = String(args[1]); });
  });

  it("keeps a rule revoked while it is being used and another one is added", async () => {
    await Promise.all([
      touchTrustedDappPolicy("rule"),
      upsertTrustedDappPolicy({ ...rule, id: "other", origin: "wc:b" }),
      removeTrustedDappPolicy("rule"),
      touchTrustedDappPolicy("rule"),
    ]);
    expect((await loadWalletState())!.trustedDappPolicies).toEqual([expect.objectContaining({ id: "other" })]);
  });

  it("changes nothing without a wallet", async () => {
    saved = null;
    const update = jest.fn((state: StoredWalletState) => state);
    await expect(updateWalletState(update)).resolves.toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(saved).toBeNull();
  });

  it("keeps what the user changed while token metadata was loading", async () => {
    let answer!: () => void;
    const slow = new Promise<void>((resolve) => { answer = resolve; });
    const loading = loadMissingAssetIcons(wallet, async (contract) => {
      await slow;
      if (contract === "con_gone") throw new Error("Module con_gone not found");
      return { logoUrl: "https://x.example/logo.png", logoSvg: null };
    });
    await removeTrustedDappPolicy("rule");
    await updateWalletState((state) => ({ ...state, publicKey: "new account" }));
    answer();
    const result = await loading;

    expect(result).toEqual(await loadWalletState());
    expect(result).toMatchObject({
      publicKey: "new account",
      trustedDappPolicies: [],
      watchedAssets: [{ contract: "currency", icon: "https://x.example/logo.png" }, { contract: "con_gone" }],
      assetNetworkStates: { local: { con_gone: { status: "not_found" } } },
    });
  });

  it("does not write when no metadata was found", async () => {
    mockAsyncStorage.setItem.mockClear();
    const result = await loadMissingAssetIcons(wallet, async () => { throw new Error("offline"); });
    expect(result).toBe(wallet);
    expect(mockAsyncStorage.setItem).not.toHaveBeenCalled();
  });
});

describe("secure storage adapter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("preserves candidate keys across an overlapping stale settings write", async () => {
    let saved: string | null = null;
    mockAsyncStorage.getItem.mockImplementation(async () => saved);
    mockAsyncStorage.setItem.mockImplementation(async (...args: unknown[]) => { saved = String(args[1]); });
    const stale = { publicKey: "a".repeat(64), walletEncryption: { salt: "salt", iterations: 600000 }, encryptedPrivateKey: "cipher" } as StoredWalletState;
    await replaceWalletState(stale);
    await Promise.all([
      saveWalletState({ ...stale, encryptedAccountVault: "future-keys", accountVaultRevision: 1 }),
      saveWalletState(stale)
    ]);
    expect((await loadWalletState())!.encryptedAccountVault).toBe("future-keys");
    expect((await loadWalletState())!.accountVaultRevision).toBe(1);
    mockAsyncStorage.getItem.mockReset(); mockAsyncStorage.setItem.mockReset();
  });

  it("treats SecureStore read failures as an absent unlocked session", async () => {
    rejectSecureStoreGetOnce(new Error("A required entitlement isn't present."));

    await expect(loadUnlockedSession()).resolves.toBeNull();
  });

  it("treats SecureStore read failures as an absent biometric session", async () => {
    rejectSecureStoreGetOnce(new Error("A required entitlement isn't present."));

    await expect(loadBiometricSessionKey()).resolves.toBeNull();
  });

  it("does not fail session clearing when SecureStore delete is unavailable", async () => {
    rejectSecureStoreDelete(new Error("A required entitlement isn't present."));

    await expect(clearUnlockedSession()).resolves.toBeUndefined();
  });

  it("stores only a device-bound versioned unlocked session", async () => {
    const session = {
      version: 2 as const,
      publicKey: "aa".repeat(32),
      sessionKey: "wrapped-session-key",
      expiresAt: Date.now() + 60_000,
    };

    await saveUnlockedSession(session);

    expect(mockSecureStore.setItemAsync).toHaveBeenCalledWith(
      "xian_unlocked_session",
      JSON.stringify(session),
      {
        keychainAccessible: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
        keychainService: "xian_unlocked_session",
      }
    );
  });

  it("deletes legacy unlocked sessions containing raw secrets and stays locked", async () => {
    mockSecureStoreGetOnce(JSON.stringify({
      privateKey: "11".repeat(32),
      mnemonic: "legacy mnemonic",
      sessionKey: "legacy-session-key",
      expiresAt: Date.now() + 60_000,
    }));

    await expect(loadUnlockedSession()).resolves.toBeNull();
    expect(mockSecureStore.deleteItemAsync).toHaveBeenCalledWith(
      "xian_unlocked_session",
      {
        keychainAccessible: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
        keychainService: "xian_unlocked_session",
      }
    );
  });

  it("deletes malformed versioned sessions instead of partially restoring them", async () => {
    mockSecureStoreGetOnce(JSON.stringify({
      version: 2,
      publicKey: "not-a-public-key",
      sessionKey: "session-key",
      expiresAt: Date.now() + 60_000,
    }));

    await expect(loadUnlockedSession()).resolves.toBeNull();
    expect(mockSecureStore.deleteItemAsync).toHaveBeenCalledTimes(1);
  });

  it("stores positive DEX availability per network key", async () => {
    mockAsyncStorageGetOnce(JSON.stringify([
      {
        networkKey: "other|http://rpc",
        contract: "con_dex",
        checkedAt: "2026-06-05T00:00:00.000Z",
      },
    ]));

    await saveDexAvailability({
      networkKey: "local|http://127.0.0.1:26657",
      contract: "con_dex",
      checkedAt: "2026-06-05T12:00:00.000Z",
    });

    const stored = JSON.parse(String((mockAsyncStorage.setItem as jest.Mock).mock.calls[0]?.[1]));
    expect(stored).toEqual([
      {
        networkKey: "local|http://127.0.0.1:26657",
        contract: "con_dex",
        checkedAt: "2026-06-05T12:00:00.000Z",
      },
      {
        networkKey: "other|http://rpc",
        contract: "con_dex",
        checkedAt: "2026-06-05T00:00:00.000Z",
      },
    ]);

    mockAsyncStorageGetOnce(JSON.stringify(stored));
    await expect(loadDexAvailability("local|http://127.0.0.1:26657")).resolves.toEqual({
      networkKey: "local|http://127.0.0.1:26657",
      contract: "con_dex",
      checkedAt: "2026-06-05T12:00:00.000Z",
    });
  });
});

describe("remembered names", () => {
  it("keeps each name once per account and network", async () => {
    let saved: string | null = null;
    (mockAsyncStorage.getItem as jest.Mock).mockImplementation(async () => saved);
    (mockAsyncStorage.setItem as jest.Mock).mockImplementation(async (...args: unknown[]) => { saved = String(args[1]); });
    await expect(loadRememberedNames("local|alice")).resolves.toEqual([]);
    await rememberName("local|alice", "alice");
    await rememberName("local|alice", "wonder");
    await rememberName("local|alice", "alice");
    await rememberName("local|bob", "bob");
    await expect(loadRememberedNames("local|alice")).resolves.toEqual(["wonder", "alice"]);
    await expect(loadRememberedNames("local|bob")).resolves.toEqual(["bob"]);

    for (const broken of ["{", "7", "null", JSON.stringify({ "local|alice": "alice" })]) {
      saved = broken;
      await expect(loadRememberedNames("local|alice")).resolves.toEqual([]);
    }
  });
});

describe("transactions sent for sites", () => {
  it("remembers the newest 50, also when two are saved at once or the record is broken", async () => {
    let saved: string | null = "{";
    (mockAsyncStorage.getItem as jest.Mock).mockImplementation(async () => saved);
    (mockAsyncStorage.setItem as jest.Mock).mockImplementation(async (...args: unknown[]) => { saved = String(args[1]); });
    await expect(loadSentForSite("site:0")).resolves.toBeUndefined();
    await Promise.all(Array.from({ length: 51 }, (_, id) => saveSentForSite(`site:${id}`, `HASH${id}`)));
    await expect(loadSentForSite("site:0")).resolves.toBeUndefined();
    await expect(loadSentForSite("site:1")).resolves.toBe("HASH1");
    await expect(loadSentForSite("site:50")).resolves.toBe("HASH50");
    await expect(loadSentForSite("other:50")).resolves.toBeUndefined();
    for (const broken of ["null", "7", "[null, 3]"]) {
      saved = broken;
      await expect(loadSentForSite("site:50")).resolves.toBeUndefined();
    }
  });
});

function rejectSecureStoreGetOnce(error: Error): void {
  (
    mockSecureStore.getItemAsync as unknown as {
      mockRejectedValueOnce: (value: Error) => void;
    }
  ).mockRejectedValueOnce(error);
}

function mockSecureStoreGetOnce(value: unknown): void {
  (
    mockSecureStore.getItemAsync as unknown as {
      mockResolvedValueOnce: (value: unknown) => void;
    }
  ).mockResolvedValueOnce(value);
}

function rejectSecureStoreDelete(error: Error): void {
  (
    mockSecureStore.deleteItemAsync as unknown as {
      mockRejectedValue: (value: Error) => void;
    }
  ).mockRejectedValue(error);
}

function mockAsyncStorageGetOnce(value: unknown): void {
  (
    mockAsyncStorage.getItem as unknown as {
      mockResolvedValueOnce: (value: unknown) => void;
    }
  ).mockResolvedValueOnce(value);
}
