import { loadPrivatePaymentFeeCap } from "@xian-tech/client/matrict";
import {
  estimatePrivatePaymentChi, isPrivatePaymentCall, parsePrivateNodePin,
  privateHistoryOptions, quotePrivatePaymentChi, requirePrivatePaymentChi, type PrivatePaymentCall,
} from "@xian-tech/client/matrict-product";
import { loadUnlockedWalletMaterial, mobileAccountVault, privateSessionGeneration, signWalletTransaction } from "./wallet-controller";
/**
 * Mobile RPC wrapper built on top of the shared Xian JS client.
 * Custom methods remain only for endpoints that are not yet modeled there.
 */
import {
  chiToSupply as chiForEstimate,
  fixedValueText,
  lookupAccount,
  type NameOwnerClient,
  type NamedAccount,
  NonceReservationError,
  type SimulateRequest,
  type TransactionReceipt,
  type TransactionSubmission,
  XianClient,
  type XianTokenBalance
} from "@xian-tech/client";
import type {
  BroadcastMode,
  XianSignedTransaction,
  XianUnsignedTransaction
} from "@xian-tech/provider";
import {
  isMissingContractError,
  messageFromUnknown,
  type WalletAsset,
} from "./assets";
import { assertRpcTransportAllowed, ChainMismatchError, requireConfiguredChain } from "./network-security";
import { SimulationFailedError, simulationFailure } from "./simulation";
import { watchTransfers, type ReceivedAmount } from "./transfer-feed";

/** Nodes drop a waiting transaction after five minutes. The client forgets it with the app. */
const EARLIER_SEND_OPEN = "An earlier transaction of this account is not confirmed yet. Wait for it. " +
  "If it does not arrive within 10 minutes, close the app completely and open it again.";

export interface BalanceResult {
  contract: string;
  balance: string | null;
  status: "available" | "not_found" | "unknown";
  error?: string;
}

function base64ToUtf8(value: string): string {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function normalizeMessage(value: unknown): string | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value === "object" && "result" in value && typeof value.result === "string") {
    return value.result;
  }
  return typeof value === "string" ? value : String(value);
}

function requireReviewedPrivateBudget(call: PrivatePaymentCall & { chi?: number | bigint; chiSupplied?: number | bigint }): void {
  if (isPrivatePaymentCall(call) && call.chiSupplied == null && call.chi == null)
    throw Error("Review a fee budget for this private XIAN operation before building or sending it.");
}

interface AbciResult {
  result?: {
    response?: {
      value?: string;
      code?: number;
    };
  };
}

export interface TxHistoryRecord {
  tx_hash: string;
  block_height?: number | null;
  block_hash?: string | null;
  block_time?: string | number | null;
  tx_index?: number | null;
  sender: string;
  nonce?: number | null;
  contract: string;
  function: string;
  success: boolean;
  status_code?: number | null;
  chi_used?: number | null;
  created_at?: string | null;
  result?: unknown;
  payload?: TxHistoryPayload | string | null;
  envelope?: unknown;
  /** Wallet-local fallback row for nodes without indexed transaction history. */
  local?: boolean;
  local_status?: "pending" | "accepted" | "rejected" | "finalized";
}

export interface TxHistoryPayload {
  sender?: string;
  nonce?: number;
  contract?: string;
  function?: string;
  kwargs?: Record<string, unknown>;
  [key: string]: unknown;
}

/** A simulated chi estimate and the chi to supply for it. */
export interface ChiEstimate {
  estimated: number;
  /** The estimate plus the SDK's fixed margin, within the transaction cap. */
  supply: number;
}

/**
 * The chi to supply for a reviewed transaction. Screens only reach review
 * after a successful simulation (or with a manual chi), so a missing estimate
 * is a bug; guessing a budget would lock funds for nothing.
 */
export function chiToSupply(estimate: ChiEstimate | null | undefined): number {
  if (!estimate) throw new Error("The transaction has not been simulated yet. Review it again.");
  return estimate.supply;
}

export { ChainMismatchError };

export interface RpcClientOptions {
  allowInsecureHttp?: boolean;
  /** The chain the network was configured for; signing for another is refused. */
  expectedChainId?: string;
}

/** What a wallet send reports: admission, and execution once its receipt arrived. */
type SendStatus = Pick<TransactionSubmission, "submitted" | "admission" | "finalized" | "txHash">;

export interface SendOutcome extends SendStatus {
  executionFailed?: boolean;
  message?: string;
}

/** A receipt establishes execution independently of the observed admission. */
function executedOutcome(submission: SendStatus, receipt: TransactionReceipt): SendOutcome {
  const outcome = {
    submitted: submission.submitted,
    admission: submission.admission,
    finalized: true,
    txHash: submission.txHash ?? receipt.txHash
  };
  if (receipt.success === false) {
    return { ...outcome, executionFailed: true, message: normalizeMessage(receipt.message) ?? "Transaction failed" };
  }
  return outcome;
}

export class XianRpcClient {
  private readonly client: XianClient;
  private readonly allowInsecureHttp: boolean;
  private readonly expectedChainId: string | undefined;

  constructor(private readonly rpcUrl: string, options: RpcClientOptions = {}) {
    this.allowInsecureHttp = options.allowInsecureHttp === true;
    this.expectedChainId = options.expectedChainId;
    this.client = new XianClient({ rpcUrl, vmProfile: "xian_vm_v2" });
  }

  /** The chain the RPC serves, which every signature is bound to; refused when it is not the configured one. */
  async signingChainId(): Promise<string> {
    return requireConfiguredChain(await this.getChainId(), this.expectedChainId);
  }

  private assertTransportAllowed(): void {
    assertRpcTransportAllowed(this.rpcUrl, this.allowInsecureHttp);
  }

  private async abciQuery(path: string): Promise<unknown> {
    this.assertTransportAllowed();
    const url = new URL(`${this.rpcUrl.replace(/\/+$/, "")}/abci_query`);
    url.searchParams.set("path", `"${path}"`);
    const response = await fetch(url.toString(), { method: "POST" });
    if (!response.ok) {
      throw new Error(`RPC error: ${response.status}`);
    }
    const text = await response.text();
    if (!text.trim()) {
      return null;
    }
    let data: AbciResult;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
    const value = data?.result?.response?.value;
    if (!value) {
      return null;
    }
    let decoded = "";
    try {
      decoded = base64ToUtf8(value);
    } catch {
      return null;
    }
    if (!decoded.trim()) {
      return null;
    }
    try {
      return JSON.parse(decoded);
    } catch {
      return decoded;
    }
  }

  async getTransactionHistory(
    address: string,
    limit: number = 50,
    offset: number = 0
  ): Promise<TxHistoryRecord[]> {
    const result = await this.abciQuery(
      `/txs_by_sender/${address}/limit=${limit}/offset=${offset}`
    );
    if (Array.isArray(result)) {
      return result as TxHistoryRecord[];
    }
    if (
      result &&
      typeof result === "object" &&
      "items" in (result as Record<string, unknown>)
    ) {
      const items = (result as { items: unknown }).items;
      return Array.isArray(items) ? (items as TxHistoryRecord[]) : [];
    }
    // An account without transactions gets an empty list; a node without an index says something else.
    throw new Error("The node has no transaction history");
  }

  async getChainId(): Promise<string> {
    this.assertTransportAllowed();
    return this.client.getChainId();
  }

  async getChiRate(): Promise<number | null> {
    try {
      this.assertTransportAllowed();
      const rate = await this.client.getChiRate();
      return rate != null ? Number(rate) : null;
    } catch {
      return null;
    }
  }

  /** Every token the address holds, as the node's index lists them; none on a node without an index. */
  async getTokenBalances(address: string): Promise<XianTokenBalance[]> {
    this.assertTransportAllowed();
    const held: XianTokenBalance[] = [];
    for (;;) {
      const { items, total } = await this.client.getTokenBalances(address, { limit: 200, offset: held.length });
      held.push(...items);
      if (items.length === 0 || held.length >= total) return held;
    }
  }

  async getTokenMetadata(contract: string): Promise<{
    name: string | null;
    symbol: string | null;
    logoUrl: string | null;
    logoSvg: string | null;
  }> {
    this.assertTransportAllowed();
    const metadata = await this.client.getTokenMetadata(contract);
    if (!metadata.name && !metadata.symbol) await this.assertContractExists(contract);
    return metadata;
  }

  /** The node answers a question about a contract it does not have with nothing, not with an error. */
  private async assertContractExists(contract: string): Promise<void> {
    if ((await this.client.getContractMethods(contract)).length === 0) {
      throw new Error(`Module ${contract} not found`);
    }
  }

  async getBalance(
    address: string,
    contract: string = "currency"
  ): Promise<string | null> {
    return (await this.getBalanceResult(address, contract)).balance;
  }

  async getBalanceResult(
    address: string,
    contract: string = "currency"
  ): Promise<BalanceResult> {
    try {
      this.assertTransportAllowed();
      const result = await this.client.getBalance(address, { contract });
      if (isMissingContractError(result)) {
        return {
          contract,
          balance: null,
          status: "not_found",
          error: messageFromUnknown(result),
        };
      }
      if (result == null) {
        await this.assertContractExists(contract);
        return {
          contract,
          balance: "0",
          status: "available",
        };
      }
      return {
        contract,
        balance: fixedValueText(result) ?? String(result),
        status: "available",
      };
    } catch (error) {
      return {
        contract,
        balance: null,
        status: isMissingContractError(error) ? "not_found" : "unknown",
        error: messageFromUnknown(error),
      };
    }
  }

  async getMultipleBalances(
    address: string,
    contracts: string[]
  ): Promise<Record<string, string | null>> {
    const results = await this.getMultipleBalanceResults(address, contracts);
    return Object.fromEntries(
      results.map((result) => [result.contract, result.balance])
    );
  }

  async getMultipleBalanceResults(
    address: string,
    contracts: Array<string | WalletAsset>
  ): Promise<BalanceResult[]> {
    const balanceResults = await Promise.all(
      contracts.map((entry) => {
        const contract = typeof entry === "string" ? entry : entry.contract;
        return this.getBalanceResult(address, contract);
      })
    );
    return balanceResults;
  }

  /** Follows transfers of these tokens to and from `address` until the returned function is called. */
  watchTransfers(address: string, contracts: string[], onChange: (received: ReceivedAmount[]) => void): () => void {
    this.assertTransportAllowed();
    return watchTransfers(this.rpcUrl, address, contracts, onChange);
  }

  async getContractMethods(
    contract: string
  ): Promise<{ name: string; arguments: { name: string; type: string }[] }[]> {
    this.assertTransportAllowed();
    return this.client.getContractMethods(contract);
  }

  async getState(
    contract: string,
    variable: string,
    keys: string[] = []
  ): Promise<unknown> {
    this.assertTransportAllowed();
    return this.client.getState(contract, variable, keys);
  }

  /** For the SDK's questions about names. */
  nameClient(): NameOwnerClient {
    this.assertTransportAllowed();
    return this.client;
  }

  /** Who a name or an account is; null for a name nobody has. */
  async lookupAccount(text: string): Promise<NamedAccount | null> {
    this.assertTransportAllowed();
    return lookupAccount(this.client, text);
  }

  async call(request: SimulateRequest): Promise<unknown> {
    this.assertTransportAllowed();
    return this.client.call(request);
  }

  private async privateFeeContext(sender: string, chainId?: string) {
    const material = await loadUnlockedWalletMaterial();
    if (!material) throw Error("Unlock the wallet to use the private XIAN profile.");
    const { state } = material;
    const stored = state.privateProfiles?.find(p => p.network === state.activeNetworkId);
    if (!stored) throw Error("Configure a private XIAN network profile first.");
    const pin = parsePrivateNodePin(stored.pin);
    const selectedChain = state.networkPresets.find(p => p.id === state.activeNetworkId)?.chainId;
    const chainMismatch = [chainId, this.expectedChainId, selectedChain].some(id => id !== undefined && id !== pin.chain_id);
    const rpcMismatch = [state.rpcUrl, this.rpcUrl].some(url => new URL(url).href !== pin.rpc_url);
    if (chainMismatch || rpcMismatch || state.publicKey !== sender)
      throw Error("The fee payer or private network profile changed.");
    const lease = JSON.stringify([privateSessionGeneration(), state.activeNetworkId, state.walletEncryption, pin]);
    return { pin, lease };
  }

  private async privateFeePolicy(sender: string, chainId?: string) {
    const { pin, lease } = await this.privateFeeContext(sender, chainId);
    const guard = async () => {
      if ((await this.privateFeeContext(sender, chainId)).lease !== lease)
        throw Error("The private wallet or network profile changed.");
    };
    const cap = await loadPrivatePaymentFeeCap(privateHistoryOptions(pin));
    await guard();
    return { cap, guard };
  }

  async estimatePrivateAllowance(sender: string, call: PrivatePaymentCall, maxTxChi: number): Promise<number> {
    this.assertTransportAllowed();
    return estimatePrivatePaymentChi(this.client, sender, call, maxTxChi);
  }

  async estimateChi(opts: {
    sender: string;
    contract: string;
    function: string;
    kwargs: Record<string, unknown>;
  }): Promise<ChiEstimate> {
    this.assertTransportAllowed();
    if (isPrivatePaymentCall(opts)) {
      if (opts.contract !== "currency") throw Error("Keep native pool records local and supply an explicit chi budget.");
      const { cap, guard } = await this.privateFeePolicy(opts.sender);
      const quote = await quotePrivatePaymentChi(this.client, opts.sender, opts, cap);
      await guard();
      return quote;
    }
    const { estimated, simulation } = await this.client.estimateChi({
      sender: opts.sender,
      contract: opts.contract,
      function: opts.function,
      kwargs: opts.kwargs
    });
    const estimate = { estimated, supply: chiForEstimate(estimated, undefined, opts) };
    const failure = simulationFailure(simulation);
    if (failure !== undefined) {
      throw new SimulationFailedError(estimate, failure);
    }
    return estimate;
  }

  async buildTransaction(opts: {
    sender: string;
    contract: string;
    function: string;
    kwargs: Record<string, unknown>;
    chainId?: string;
    chi?: number | bigint;
    chiSupplied?: number | bigint;
  }): Promise<XianUnsignedTransaction> {
    this.assertTransportAllowed();
    requireReviewedPrivateBudget(opts);
    return this.client.buildTx({
      sender: opts.sender,
      contract: opts.contract,
      function: opts.function,
      kwargs: opts.kwargs,
      chainId: opts.chainId ?? (await this.signingChainId()),
      chi: opts.chi,
      chiSupplied: opts.chiSupplied
    });
  }

  async assertLegacyMessageSigning(sender: string): Promise<void> {
    this.assertTransportAllowed();
    const material = await loadUnlockedWalletMaterial();
    if (!material || material.state.publicKey !== sender) throw new Error("wallet account changed");
    await mobileAccountVault(material, this.client).assertLegacyMessageSigning(sender);
  }

  async signTransaction(
    privateKey: string,
    tx: XianUnsignedTransaction,
    beforeSign?: () => Promise<void>,
  ): Promise<XianSignedTransaction> {
    this.assertTransportAllowed();
    const policy = isPrivatePaymentCall(tx.payload)
      ? await this.privateFeePolicy(tx.payload.sender, tx.payload.chain_id)
      : undefined;
    if (policy) {
      const chi = tx.payload.chi_supplied;
      requirePrivatePaymentChi(typeof chi === "bigint" ? Number(chi) : chi, policy.cap);
    }
    await beforeSign?.();
    const signed = await signWalletTransaction(this.client, privateKey, tx);
    await policy?.guard();
    return signed;
  }

  async getPrivateReceipt(hash:string) { this.assertTransportAllowed(); return this.client.getTx(hash); }

  async broadcastSignedTransaction(
    tx: XianSignedTransaction,
    options?: {
      mode?: BroadcastMode;
      waitForTx?: boolean;
      timeoutMs?: number;
      pollIntervalMs?: number;
    }
  ): Promise<TransactionSubmission> {
    this.assertTransportAllowed();
    return this.client.broadcastTx(tx, options);
  }

  async sendTransaction(opts: {
    privateKey: string;
    contract: string;
    function: string;
    kwargs: Record<string, unknown>;
    chi: number | bigint;
  }): Promise<SendOutcome> {
    let localHash: string | undefined;
    let submission: SendStatus & Pick<TransactionSubmission, "receipt" | "message">;
    try {
      submission = await this.sendCall({
        ...opts,
        mode: "checktx",
        onPreparedTransaction: async ({ txHash }) => { localHash = txHash; }
      });
    } catch (error) {
      // After signing, a dropped reply can hide a committed transfer. Look up
      // the exact bytes once through the usual receipt path, never resend.
      if (!localHash) throw error;
      submission = { submitted: true, admission: "unknown", finalized: false, txHash: localHash };
    }
    if (submission.receipt) return executedOutcome(submission, submission.receipt);
    if (submission.submitted && submission.admission !== "rejected") {
      const receipt = await this.receiptWithin(submission.txHash, 10_000);
      if (receipt) return executedOutcome(submission, receipt);
    }
    return {
      submitted: submission.submitted,
      admission: submission.admission,
      finalized: submission.finalized,
      txHash: submission.txHash,
      message: normalizeMessage(submission.message)
    };
  }

  /** Automatic calls use the SDK's serialized release/quarantine nonce lifecycle. */
  async sendCall(opts: {
    beforeSign?: () => Promise<void>;
    onPreparedTransaction?:(prepared:import("@xian-tech/client").PreparedTransaction)=>Promise<void>;
    privateKey: string;
    contract: string;
    function: string;
    kwargs: Record<string, unknown>;
    chainId?: string;
    chi?: number | bigint;
    chiSupplied?: number | bigint;
    mode?: BroadcastMode;
    waitForTx?: boolean;
    timeoutMs?: number;
    pollIntervalMs?: number;
  }): Promise<TransactionSubmission> {
    this.assertTransportAllowed();
    requireReviewedPrivateBudget(opts);
    const { privateKey, beforeSign, chainId: requestedChainId, ...request } = opts;
    const chainId = await this.signingChainId();
    if (requestedChainId !== undefined && requestedChainId !== chainId) {
      throw new ChainMismatchError(chainId, requestedChainId);
    }
    const material = await loadUnlockedWalletMaterial();
    if (!material || material.privateKey !== privateKey) throw new Error("wallet is locked");
    const sender = material.state.publicKey;
    return this.client.sendTx({
      ...request, chainId, sender,
      signer: {
        getAddress: () => sender,
        signMessage: () => { throw new Error("transaction required"); },
        signTransaction: tx => this.signTransaction(privateKey, tx, beforeSign)
      }
    }).catch((error) => { throw error instanceof NonceReservationError ? new Error(EARLIER_SEND_OPEN) : error; });
  }

  /** The receipt of an admitted transaction, or null when none arrives in time. */
  async receiptWithin(txHash: string | undefined, timeoutMs: number): Promise<TransactionReceipt | null> {
    if (!txHash) {
      return null;
    }
    try {
      return await this.client.waitForTx(txHash, { timeoutMs, pollIntervalMs: 1_000 });
    } catch {
      return null;
    }
  }
}
