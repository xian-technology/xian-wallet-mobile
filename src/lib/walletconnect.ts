import "@walletconnect/react-native-compat";
import "fast-text-encoding";

import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { Core } from "@walletconnect/core";
import {
  formatJsonRpcError,
  formatJsonRpcResult
} from "@walletconnect/jsonrpc-utils";
import { getSdkError } from "@walletconnect/utils";
import { WalletKit, type WalletKitTypes } from "@reown/walletkit";
import {
  createXianMessageSigningPayload,
  Ed25519Signer,
  type TransactionSubmission
} from "@xian-tech/client";
import {
  createXianDappPolicyForRequest,
  findMatchingXianDappPolicy,
  parseXianDappAction,
  xianChainIdFromCaip2,
  type BroadcastMode,
  type XianDappPolicy,
  type XianDappPolicyArgumentScope,
  type XianProviderRequest,
  type XianTransactionIntent,
  type XianUnsignedTransaction,
  type XianWatchAssetRequest,
} from "@xian-tech/provider";

import {
  loadSentForSite,
  loadWalletState,
  saveSentForSite,
  touchTrustedDappPolicy,
  updateWalletState,
  upsertTrustedDappPolicy,
  type StoredWalletState,
} from "./storage";
import { loadUnlockedWalletMaterial } from "./wallet-controller";
import { ChainMismatchError, XianRpcClient } from "./rpc-client";
import { rpcClientForState } from "./network-client";
import {
  activityNetworkKey,
  makeLocalActivityTx,
  saveLocalActivityTx,
} from "./local-activity";
import { isUnsafeMessageToSign } from "./signing-policy";
import { SimulationFailedError } from "./simulation";
import {
  authorizeXianWalletConnectRequest,
  buildXianApprovedNamespaces,
  WalletConnectScopeError,
  walletConnectVerification,
  type WalletConnectApprovedNamespace,
  type WalletConnectSessionNamespace,
  type WalletConnectVerification,
} from "./walletconnect-policy";

const WALLETCONNECT_NATIVE_REDIRECT = "xianwallet://";
const WALLETCONNECT_ORIGIN_PREFIX = "wc:";
// A session ends seven days after its approval; this wallet never extends one.
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// How long a site's transaction is followed until the wallet looks at its effect.
const SETTLE_TIMEOUT_MS = 30_000;
const TRUSTED_DAPP_POLICY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type WalletKitClient = Awaited<ReturnType<typeof WalletKit.init>>;

interface WalletConnectMetadata {
  name?: string;
  description?: string;
  url?: string;
  icons?: string[];
}

interface WalletConnectSession {
  topic: string;
  expiry?: number;
  namespaces?: Record<string, WalletConnectSessionNamespace>;
  peer?: {
    metadata?: WalletConnectMetadata;
  };
}

export interface WalletConnectSessionSummary {
  topic: string;
  name: string;
  url?: string;
  icon?: string;
  connectedAt?: number;
}

export interface DappSessionProposal {
  id: number;
  name: string;
  description?: string;
  url?: string;
  icon?: string;
  /** What approving grants. */
  chains: string[];
  methods: string[];
  verification: WalletConnectVerification;
  raw: WalletKitTypes.SessionProposal;
}

export interface DappSessionRequest {
  id: number;
  topic: string;
  origin: string;
  sessionName: string;
  caipChainId?: string;
  chainId?: string;
  request: XianProviderRequest;
  verification: WalletConnectVerification;
  // Chi limit a transaction request will sign: null when unknown, undefined
  // for requests that do not send a transaction.
  chi?: string | null;
  // The simulation of a send-call whose site chose the chi, and the chi rate,
  // so the approval can say what the limit's unused chi costs.
  chiEstimate?: { estimated: number; supply: number };
  chiRate?: number | null;
  trustSuggestion?: {
    label: string;
    description: string;
    broadLabel: string;
    broadDescription: string;
    broadWarning: string;
    exactScope: XianDappPolicyArgumentScope;
    broadScope: XianDappPolicyArgumentScope;
  };
}

export interface WalletConnectRuntimeState {
  configured: boolean;
  sessions: WalletConnectSessionSummary[];
  proposals: DappSessionProposal[];
  requests: DappSessionRequest[];
}

const subscribers = new Set<() => void>();
const settledListeners = new Set<() => void>();
let walletKitPromise: Promise<WalletKitClient> | null = null;
let walletKit: WalletKitClient | null = null;
let listenersAttached = false;
let proposals: DappSessionProposal[] = [];
let requests: DappSessionRequest[] = [];
// Proposals whose approval or rejection is underway; same rule as requests.
const proposalsInFlight = new Set<number>();
// Requests whose approval or rejection is underway. A request is answered at
// most once, so a second resolution (double tap, back gesture during approval)
// must not execute or answer it again.
const requestsInFlight = new Set<number>();

function configuredProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as
    | { walletConnectProjectId?: unknown }
    | undefined;
  const fromExtra =
    typeof extra?.walletConnectProjectId === "string"
      ? extra.walletConnectProjectId
      : undefined;
  const processEnv = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env;
  const fromEnv = processEnv?.EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID;
  const projectId = (fromExtra ?? fromEnv ?? "").trim();
  return projectId.length > 0 ? projectId : null;
}

function wcOrigin(topic: string): string {
  return `${WALLETCONNECT_ORIGIN_PREFIX}${topic}`;
}

function emitChange(): void {
  for (const subscriber of subscribers) {
    subscriber();
  }
}

function metadataName(metadata: WalletConnectMetadata | undefined): string {
  return metadata?.name?.trim() || metadata?.url?.trim() || "Connected dapp";
}

function summarizeSession(session: WalletConnectSession): WalletConnectSessionSummary {
  const metadata = session.peer?.metadata;
  return {
    topic: session.topic,
    name: metadataName(metadata),
    url: metadata?.url,
    icon: metadata?.icons?.[0],
    connectedAt: session.expiry ? session.expiry * 1000 - SESSION_TTL_MS : undefined
  };
}

function sessionName(topic: string): string {
  const session = walletKit?.getActiveSessions()[topic] as
    | WalletConnectSession
    | undefined;
  return metadataName(session?.peer?.metadata);
}

function firstParamObject(
  params: unknown[] | Record<string, unknown> | undefined
): Record<string, unknown> {
  if (Array.isArray(params)) {
    const [first] = params;
    return isRecord(first) ? first : {};
  }
  return isRecord(params) ? params : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function parseXianNumber(value: unknown): number | bigint | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : parsed;
  }
  throw new TypeError("Xian number fields must be non-negative integers");
}

function jsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(jsonSafe);
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, jsonSafe(entry)])
    );
  }
  return value;
}

function normalizeWatchAsset(
  value: unknown
): XianWatchAssetRequest["options"] {
  const root = isRecord(value) ? value : {};
  const options = isRecord(root.options) ? root.options : root;
  const contract = options.contract;
  if (typeof contract !== "string" || !contract.trim()) {
    throw new TypeError("xian_watchAsset requires a token contract");
  }
  return {
    contract: contract.trim(),
    name: typeof options.name === "string" ? options.name.trim() || undefined : undefined,
    symbol:
      typeof options.symbol === "string" ? options.symbol.trim() || undefined : undefined,
    icon: typeof options.icon === "string" ? options.icon.trim() || undefined : undefined,
    decimals:
      typeof options.decimals === "number" &&
      Number.isInteger(options.decimals) &&
      options.decimals >= 0
        ? options.decimals
        : undefined,
  };
}

function txPayload(tx: XianUnsignedTransaction): XianUnsignedTransaction["payload"] {
  return tx.payload;
}

async function activeChainIdForState(
  state: StoredWalletState,
  rpc: XianRpcClient
): Promise<string> {
  try {
    return await rpc.signingChainId();
  } catch (error) {
    if (error instanceof ChainMismatchError) {
      throw error;
    }
    const activePreset =
      state.networkPresets.find((preset) => preset.id === state.activeNetworkId) ??
      state.networkPresets[0];
    if (activePreset?.chainId) {
      return activePreset.chainId;
    }
    throw new Error("wallet chain is unavailable");
  }
}

async function updateWalletConnectOrigin(
  topic: string,
  connected: boolean
): Promise<void> {
  const origin = wcOrigin(topic);
  await updateWalletState((state) => {
    const others = state.connectedOrigins.filter((entry) => entry !== origin);
    return {
      ...state,
      connectedOrigins: connected ? [...others, origin] : others,
      trustedDappPolicies: connected
        ? state.trustedDappPolicies ?? []
        : (state.trustedDappPolicies ?? []).filter((policy) => policy.origin !== origin)
    };
  });
}

async function executionContext(expectedChainId?: string): Promise<{
  state: StoredWalletState;
  privateKey: string;
  rpc: XianRpcClient;
  chainId: string;
}> {
  const material = await loadUnlockedWalletMaterial();
  if (!material) {
    throw new Error("wallet is locked");
  }
  const { state, privateKey } = material;
  const rpc = rpcClientForState(state);
  const chainId = await activeChainIdForState(state, rpc);
  if (expectedChainId && expectedChainId !== chainId) {
    throw new Error("wallet is connected to a different chain");
  }
  return { state, privateKey, rpc, chainId };
}

/** An RPC refusal can echo the hash without establishing a submission to track. */
const wasSent = ({ submitted, finalized }: TransactionSubmission): boolean => submitted || finalized;

async function recordSubmittedTransaction(
  rpc: XianRpcClient,
  state: StoredWalletState,
  payload: Pick<XianUnsignedTransaction["payload"], "sender" | "contract" | "function" | "kwargs">,
  result: TransactionSubmission
): Promise<void> {
  if (!wasSent(result)) return;
  const executionFailed = result.receipt?.success === false;
  const localTx = makeLocalActivityTx({
    txHash: result.txHash,
    sender: payload.sender,
    contract: payload.contract,
    function: payload.function,
    kwargs: payload.kwargs,
    admission: result.admission,
    finalized: result.finalized,
    executionFailed,
    message: executionFailed && result.message === undefined ? result.receipt?.message : result.message
  });
  if (localTx) {
    // A device storage failure cannot change the completed broadcast result.
    await saveLocalActivityTx(activityNetworkKey(state), localTx).catch(() => undefined);
  }
  // The site gets its answer at once; it follows the transaction itself.
  void announceSettled(rpc, result);
}

async function announceSettled(rpc: XianRpcClient, { finalized, txHash }: TransactionSubmission): Promise<void> {
  if (!finalized) await rpc.receiptWithin(txHash, SETTLE_TIMEOUT_MS);
  for (const listener of settledListeners) listener();
}

/** Calls back whenever a transaction a site asked for is through, or has had its time. */
export function onSiteTransactionSettled(listener: () => void): () => void {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
}

function requireIntentChain(intent: XianTransactionIntent, chainId: string): void {
  if (intent.chainId !== undefined && intent.chainId !== chainId) {
    throw new Error("transaction intent chain does not match the active wallet chain");
  }
}

/** Request ids are unique per site only. */
const sentForSiteKey = ({ topic, id }: DappSessionRequest): string => `${topic}:${id}`;

async function executeXianRequest(
  pending: DappSessionRequest,
  expectedChainId?: string,
  expectedAccount?: string
): Promise<unknown> {
  const { request } = pending;
  const { state, privateKey, rpc, chainId } = await executionContext(expectedChainId);
  if (expectedAccount && expectedAccount !== state.publicKey) {
    throw new Error("WalletConnect session is approved for a different account");
  }
  const signer = new Ed25519Signer(privateKey);

  switch (request.method) {
    case "xian_requestAccounts":
    case "xian_accounts":
      return [state.publicKey];

    case "xian_chainId":
      return chainId;

    case "xian_getWalletInfo":
      return {
        accounts: [state.publicKey],
        selectedAccount: state.publicKey,
        chainId,
        connected: true,
        locked: false,
        capabilities: {
          getWalletInfo: true,
          prepareTransaction: true,
          signMessage: true,
          signTransaction: true,
          sendTransaction: true,
          sendCall: true,
          switchChain: false,
          watchAsset: true
        }
      };

    case "xian_signMessage": {
      const { message } = firstParamObject(request.params);
      if (typeof message !== "string") {
        throw new TypeError("xian_signMessage requires a message string");
      }
      if (isUnsafeMessageToSign(message)) {
        throw new Error("refusing to sign a transaction-like payload as a plain message");
      }
      await rpc.assertLegacyMessageSigning(state.publicKey);
      return signer.signMessage(
        createXianMessageSigningPayload({
          account: state.publicKey,
          chainId,
          message
        })
      );
    }

    case "xian_prepareTransaction": {
      const { intent } = firstParamObject(request.params);
      const txIntent = intent as XianTransactionIntent;
      requireIntentChain(txIntent, chainId);
      return rpc.buildTransaction({
        sender: state.publicKey,
        contract: txIntent.contract,
        function: txIntent.function,
        kwargs: txIntent.kwargs,
        chainId,
        chi: parseXianNumber(txIntent.chi),
        chiSupplied: parseXianNumber(txIntent.chiSupplied)
      });
    }

    case "xian_signTransaction": {
      const { tx } = firstParamObject(request.params);
      const unsignedTx = tx as XianUnsignedTransaction;
      const payload = txPayload(unsignedTx);
      if (payload.sender !== state.publicKey) {
        throw new Error("transaction sender does not match the active wallet");
      }
      if (payload.chain_id !== chainId) {
        throw new Error("transaction chain does not match the active wallet chain");
      }
      return rpc.signTransaction(privateKey, unsignedTx);
    }

    case "xian_sendTransaction": {
      const { tx, mode, waitForTx, timeoutMs, pollIntervalMs } =
        firstParamObject(request.params);
      const unsignedTx = tx as XianUnsignedTransaction;
      const payload = txPayload(unsignedTx);
      if (payload.sender !== state.publicKey) {
        throw new Error("transaction sender does not match the active wallet");
      }
      if (payload.chain_id !== chainId) {
        throw new Error("transaction chain does not match the active wallet chain");
      }
      const signedTx = await rpc.signTransaction(privateKey, unsignedTx);
      const result = await rpc.broadcastSignedTransaction(signedTx, {
        mode: mode as BroadcastMode | undefined,
        waitForTx: waitForTx as boolean | undefined,
        timeoutMs: timeoutMs as number | undefined,
        pollIntervalMs: pollIntervalMs as number | undefined
      });
      await recordSubmittedTransaction(rpc, state, unsignedTx.payload, result);
      return result;
    }

    case "xian_sendCall": {
      const { intent, mode, waitForTx, timeoutMs, pollIntervalMs } =
        firstParamObject(request.params);
      const txIntent = intent as XianTransactionIntent;
      requireIntentChain(txIntent, chainId);
      const result = await rpc.sendCall({
        privateKey,
        contract: txIntent.contract,
        function: txIntent.function,
        kwargs: txIntent.kwargs,
        chainId,
        chi: parseXianNumber(txIntent.chi),
        chiSupplied: parseXianNumber(txIntent.chiSupplied),
        mode: mode as BroadcastMode | undefined,
        waitForTx: waitForTx as boolean | undefined,
        timeoutMs: timeoutMs as number | undefined,
        pollIntervalMs: pollIntervalMs as number | undefined,
        // Before it is sent: WalletConnect hands a request without an answer over again at the next start.
        onPreparedTransaction: ({ txHash }) => saveSentForSite(sentForSiteKey(pending), txHash).catch(() => undefined)
      });
      await recordSubmittedTransaction(rpc, state, {
        sender: state.publicKey, contract: txIntent.contract,
        function: txIntent.function, kwargs: txIntent.kwargs
      }, result);
      return result;
    }

    case "xian_watchAsset": {
      const asset = normalizeWatchAsset(firstParamObject(request.params));
      await updateWalletState((current) => ({
        ...current,
        watchedAssets: [
          ...current.watchedAssets.filter((entry) => entry.contract !== asset.contract),
          asset
        ]
      }));
      return true;
    }

    default:
      throw new Error(`unsupported WalletConnect request method: ${request.method}`);
  }
}

function authorizePendingRequest(
  client: WalletKitClient,
  pending: DappSessionRequest
): { account: string; chainId: string } {
  const session = client.getActiveSessions()[pending.topic] as
    | WalletConnectSession
    | undefined;
  if (!session) {
    throw new Error("WalletConnect session is no longer active");
  }
  return authorizeXianWalletConnectRequest({
    namespaces: session.namespaces,
    caipChainId: pending.caipChainId ?? "",
    method: pending.request.method,
  });
}

async function approvedNamespacesForProposal(
  proposal: WalletKitTypes.SessionProposal
): Promise<Record<string, WalletConnectApprovedNamespace>> {
  const state = await loadWalletState();
  if (!state) {
    throw new Error("wallet is not configured");
  }
  const rpc = rpcClientForState(state);
  const chainId = await activeChainIdForState(state, rpc);
  return buildXianApprovedNamespaces({
    proposal: proposal.params,
    chainId,
    account: state.publicKey,
  });
}

function proposalSummary(
  proposal: WalletKitTypes.SessionProposal,
  { xian }: Record<string, WalletConnectApprovedNamespace>
): DappSessionProposal {
  const metadata = proposal.params.proposer.metadata as WalletConnectMetadata;
  return {
    id: proposal.id,
    name: metadataName(metadata),
    description: metadata.description,
    url: metadata.url,
    icon: metadata.icons?.[0],
    chains: xian?.chains ?? [],
    methods: xian?.methods ?? [],
    verification: walletConnectVerification(proposal.verifyContext),
    raw: proposal
  };
}

function requestSummary(
  event: WalletKitTypes.SessionRequest,
  request: XianProviderRequest = event.params.request as XianProviderRequest
): DappSessionRequest {
  const chainId = xianChainIdFromCaip2(event.params.chainId);
  const action = parseXianDappAction(request);
  // An auto-approval rule needs a chi cap, so none is offered without one.
  const target =
    action?.contract && action.function && hasChi(action.chi)
      ? `${action.contract}.${action.function}`
      : undefined;
  return {
    id: event.id,
    topic: event.topic,
    origin: wcOrigin(event.topic),
    sessionName: sessionName(event.topic),
    caipChainId: event.params.chainId,
    chainId: chainId ?? undefined,
    request,
    verification: walletConnectVerification(event.verifyContext),
    chi: action ? (hasChi(action.chi) ? String(action.chi) : null) : undefined,
    trustSuggestion: target
      ? {
          label: `Auto-approve this exact ${target}`,
          description:
            "For the next 30 days, this dapp can repeat matching requests with the same arguments on this account and network.",
          broadLabel: `Auto-approve any ${target}`,
          broadDescription:
            "For the next 30 days, this dapp can send matching requests even if recipients, amounts, routes, or other arguments change.",
          broadWarning:
            "Broad auto-approval can move funds or execute contract logic without another prompt. Use it only for dapps you fully trust.",
          exactScope: "exact",
          broadScope: "any"
        }
      : undefined
  };
}

function hasChi(chi: unknown): boolean {
  return chi != null && chi !== "";
}

function siteChiSendCall(request: XianProviderRequest): Record<string, unknown> | null {
  const params = firstParamObject(request.params);
  const intent = isRecord(params.intent) ? params.intent : null;
  return request.method === "xian_sendCall" && intent != null && (hasChi(intent.chi) || hasChi(intent.chiSupplied))
    ? intent
    : null;
}

/** The simulation and chi rate for a site-chosen chi; nothing when it cannot be simulated. */
async function siteChiEstimate(
  intent: Record<string, unknown>
): Promise<Pick<DappSessionRequest, "chiEstimate" | "chiRate">> {
  try {
    const state = await loadWalletState();
    if (!state || typeof intent.contract !== "string" || typeof intent.function !== "string") {
      return {};
    }
    const rpc = rpcClientForState(state);
    const chiEstimate = await rpc.estimateChi({
      sender: state.publicKey,
      contract: intent.contract,
      function: intent.function,
      kwargs: isRecord(intent.kwargs) ? intent.kwargs : {},
    });
    const chiRate = await rpc.getChiRate().catch(() => null);
    return { chiEstimate, chiRate };
  } catch {
    return {};
  }
}

function chiLessSendCall(
  request: XianProviderRequest
): { params: Record<string, unknown>; intent: Record<string, unknown> } | null {
  const params = firstParamObject(request.params);
  const intent = isRecord(params.intent) ? params.intent : null;
  const needsChi =
    request.method === "xian_sendCall" &&
    intent != null &&
    !hasChi(intent.chi) &&
    !hasChi(intent.chiSupplied);
  return needsChi ? { params, intent } : null;
}

/**
 * The chi to supply for a send-call's simulated cost, or null when it cannot
 * be estimated. A call whose simulation fails is refused (SimulationFailedError):
 * sending it would execute, fail and pay its chi.
 */
async function estimateIntentChi(intent: Record<string, unknown>): Promise<number | null> {
  try {
    const state = await loadWalletState();
    if (!state || typeof intent.contract !== "string" || typeof intent.function !== "string") {
      return null;
    }
    const { estimated, supply } = await rpcClientForState(state).estimateChi({
      sender: state.publicKey,
      contract: intent.contract,
      function: intent.function,
      kwargs: isRecord(intent.kwargs) ? intent.kwargs : {},
    });
    return Number.isSafeInteger(estimated) && estimated > 0 ? supply : null;
  } catch (error) {
    if (error instanceof SimulationFailedError) {
      throw error;
    }
    return null;
  }
}

// Fill in the chi a send-call will use so the user reviews (and signs) it.
async function requestWithEstimatedChi(
  request: XianProviderRequest
): Promise<XianProviderRequest> {
  const call = chiLessSendCall(request);
  const chi = call ? await estimateIntentChi(call.intent) : null;
  if (!call || chi == null) {
    return request;
  }
  const nextParams = { ...call.params, intent: { ...call.intent, chi } };
  return {
    ...request,
    params: Array.isArray(request.params)
      ? [nextParams, ...request.params.slice(1)]
      : nextParams,
  };
}

async function respondWithResult(
  client: WalletKitClient,
  pending: DappSessionRequest,
  result: unknown
): Promise<void> {
  await client.respondSessionRequest({
    topic: pending.topic,
    response: formatJsonRpcResult(pending.id, jsonSafe(result))
  });
}

async function respondWithError(
  client: WalletKitClient,
  pending: DappSessionRequest,
  error: unknown
): Promise<void> {
  await client.respondSessionRequest({
    topic: pending.topic,
    response: formatJsonRpcError(
      pending.id,
      error instanceof Error ? error.message : String(error)
    )
  });
}

async function createPolicyForRequest(
  pending: DappSessionRequest,
  argumentScope: XianDappPolicyArgumentScope
): Promise<XianDappPolicy | null> {
  if (!hasChi(parseXianDappAction(pending.request)?.chi)) {
    return null;
  }
  const state = await loadWalletState();
  if (!state) {
    return null;
  }
  const rpc = rpcClientForState(state);
  const chainId = await activeChainIdForState(state, rpc);
  return createXianDappPolicyForRequest({
    id: globalThis.crypto.randomUUID(),
    origin: pending.origin,
    account: state.publicKey,
    chainId,
    request: pending.request,
    now: Date.now(),
    expiresAt: Date.now() + TRUSTED_DAPP_POLICY_TTL_MS,
    argumentScope
  });
}

/**
 * Does what the site asks, answers it and then runs `afterwards`. Resolves to the hash of the transaction
 * this sent, if any. Once one is sent, no later problem counts as a failure: it would be sent again.
 */
async function serveRequest(
  client: WalletKitClient,
  pending: DappSessionRequest,
  afterwards: () => Promise<void>
): Promise<string | undefined> {
  let sent: string | undefined;
  try {
    const authorization = authorizePendingRequest(client, pending);
    const result = await executeXianRequest(
      pending,
      authorization.chainId,
      authorization.account
    );
    sent = sentTransaction(pending.request, result);
    await respondWithResult(client, pending, result);
  } catch (error) {
    if (!sent) {
      await respondWithError(client, pending, error);
      throw error;
    }
  }
  await afterwards().catch(() => undefined); // A rule that was not saved only means asking again.
  return sent;
}

async function tryAutoApproveRequest(
  client: WalletKitClient,
  pending: DappSessionRequest
): Promise<boolean> {
  try {
    authorizePendingRequest(client, pending);
  } catch (error) {
    await respondWithError(client, pending, error);
    return true;
  }
  const material = await loadUnlockedWalletMaterial();
  if (!material) {
    return false;
  }
  const { state } = material;
  const chainId = await activeChainIdForState(state, rpcClientForState(state)).catch(() => null);
  if (!chainId) {
    return false;
  }
  const match = findMatchingXianDappPolicy(
    // Rules without a chi cap predate the cap requirement and are not honoured.
    (state.trustedDappPolicies ?? []).filter((policy) => policy.maxChi != null),
    {
      origin: pending.origin,
      account: state.publicKey,
      chainId,
      now: Date.now()
    },
    pending.request
  );
  if (!match.matched || !match.policy) {
    return false;
  }

  const { id } = match.policy;
  // A failure is the site's to handle: it has its answer.
  await serveRequest(client, pending, () => touchTrustedDappPolicy(id)).catch(() => undefined);
  return true;
}

function attachListeners(client: WalletKitClient): void {
  if (listenersAttached) {
    return;
  }
  listenersAttached = true;

  client.on("session_proposal", (proposal) => {
    void (async () => {
      try {
        const granted = await approvedNamespacesForProposal(proposal);
        proposals = [
          ...proposals.filter((entry) => entry.id !== proposal.id),
          proposalSummary(proposal, granted)
        ];
      } catch (error) {
        const reason =
          error instanceof WalletConnectScopeError
            ? getSdkError(error.reason)
            : getSdkError("UNSUPPORTED_NAMESPACE_KEY");
        await client.rejectSession({ id: proposal.id, reason });
        proposals = proposals.filter((entry) => entry.id !== proposal.id);
      }
      emitChange();
    })();
  });

  client.on("session_request", (event) => {
    void (async () => {
      let pending = requestSummary(event);
      try {
        authorizePendingRequest(client, pending);
      } catch (error) {
        await respondWithError(client, pending, error);
        emitChange();
        return;
      }
      const txHash = await loadSentForSite(sentForSiteKey(pending));
      if (txHash) {
        await respondWithResult(client, pending, { submitted: true, admission: "unknown", finalized: false, txHash });
        return;
      }
      const siteChi = siteChiSendCall(pending.request);
      try {
        pending = requestSummary(event, await requestWithEstimatedChi(pending.request));
        if (siteChi) {
          pending = { ...pending, ...(await siteChiEstimate(siteChi)) };
        }
      } catch (error) {
        await respondWithError(client, pending, error);
        emitChange();
        return;
      }
      if (await tryAutoApproveRequest(client, pending)) {
        emitChange();
        return;
      }
      requests = [
        ...requests.filter((entry) => entry.id !== pending.id),
        pending
      ];
      emitChange();
    })();
  });

  client.on("proposal_expire", ({ id }) => {
    proposals = proposals.filter((entry) => entry.id !== id);
    emitChange();
  });

  client.on("session_request_expire", ({ id }) => {
    requests = requests.filter((entry) => entry.id !== id);
    emitChange();
  });

  client.on("session_delete", ({ topic }) => {
    requests = requests.filter((entry) => entry.topic !== topic);
    void updateWalletConnectOrigin(topic, false).then(emitChange);
  });
}

export function subscribeWalletConnect(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export async function initializeWalletConnect(): Promise<void> {
  if (walletKitPromise) {
    await walletKitPromise;
    return;
  }

  const projectId = configuredProjectId();
  if (!projectId) {
    return;
  }

  walletKitPromise = (async () => {
    const core = new Core({ projectId, telemetryEnabled: false });
    const client = await WalletKit.init({
      core,
      metadata: {
        name: "Xian Wallet",
        description: "Xian mobile wallet",
        url: "https://xian.org",
        icons: [],
        redirect: {
          native: WALLETCONNECT_NATIVE_REDIRECT
        }
      }
    });
    walletKit = client;
    attachListeners(client);
    void endSessionsWithoutWallet(client).catch(() => undefined);
    emitChange();
    return client;
  })();

  await walletKitPromise;
}

export function getWalletConnectState(): WalletConnectRuntimeState {
  const sessions = walletKit
    ? Object.values(walletKit.getActiveSessions() as Record<string, WalletConnectSession>)
        .map(summarizeSession)
        .sort((left, right) => left.name.localeCompare(right.name))
    : [];

  return {
    configured: configuredProjectId() != null,
    sessions,
    proposals,
    requests
  };
}

export async function pairWalletConnectUri(uri: string): Promise<void> {
  const trimmed = uri.trim();
  if (!trimmed) {
    throw new Error("WalletConnect URI is required");
  }
  await initializeWalletConnect();
  if (!walletKit) {
    throw new Error("WalletConnect project id is not configured");
  }
  await walletKit.pair({ uri: trimmed });
}

function tryDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function extractWalletConnectUri(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const decoded = tryDecode(trimmed);
  if (decoded.startsWith("wc:")) {
    return decoded;
  }

  try {
    const url = new URL(trimmed);
    const candidates = [
      url.searchParams.get("uri"),
      url.searchParams.get("wc"),
      url.searchParams.get("walletconnect"),
      url.searchParams.get("walletConnectUri"),
      url.searchParams.get("wc_uri")
    ];
    for (const candidate of candidates) {
      if (!candidate) {
        continue;
      }
      const extracted = extractWalletConnectUri(candidate);
      if (extracted) {
        return extracted;
      }
    }
  } catch {
    // Continue with the raw-string fallback below.
  }

  const match = decoded.match(/wc:[^\s"'<>]+/);
  return match?.[0] ?? null;
}

export async function handleWalletConnectLink(url: string): Promise<boolean> {
  const uri = extractWalletConnectUri(url);
  if (!uri) {
    return false;
  }
  await pairWalletConnectUri(uri);
  return true;
}

/** The last link with a connection that no unlocked wallet has opened yet. */
let waitingLink: string | null = null;
let openLink: ((url: string) => void) | null = null;

/** Notices links from apps for as long as the wallet runs, also while it is locked. */
export function watchWalletConnectLinks(): () => void {
  const arrived = (url: string) => {
    if (openLink) openLink(url);
    else if (extractWalletConnectUri(url)) waitingLink = url;
  };
  void Linking.getInitialURL().then((url) => {
    if (url) arrived(url);
  });
  const subscription = Linking.addEventListener("url", ({ url }) => arrived(url));
  return () => subscription.remove();
}

/** Opens links, the waiting one first, until the returned function is called. */
export function openWalletConnectLinks(onError: (error: unknown) => void): () => void {
  openLink = (url) => void handleWalletConnectLink(url).catch(onError);
  if (waitingLink) openLink(waitingLink);
  waitingLink = null;
  return () => {
    openLink = null;
  };
}

function claimPendingProposal(id: number): DappSessionProposal {
  const pending = proposals.find((entry) => entry.id === id);
  if (!pending) {
    throw new Error("WalletConnect proposal not found");
  }
  if (proposalsInFlight.has(id)) {
    throw new Error("WalletConnect proposal is already being processed");
  }
  proposalsInFlight.add(id);
  return pending;
}

function removeAnsweredProposal(id: number): void {
  proposals = proposals.filter((entry) => entry.id !== id);
  emitChange();
}

/** Connects the app, then ends the sessions this one replaces. */
export async function approveWalletConnectProposal(id: number, replacedTopics: string[] = []): Promise<void> {
  await initializeWalletConnect();
  if (!walletKit) {
    throw new Error("WalletConnect project id is not configured");
  }
  const pending = claimPendingProposal(id);
  try {
    const approvedNamespaces = await approvedNamespacesForProposal(pending.raw);
    if (approvedNamespaces.xian?.chains?.join() !== pending.chains.join()) {
      throw new Error("The network changed. Reject this connection and connect again.");
    }
    const session = await walletKit.approveSession({
      id,
      namespaces: approvedNamespaces
    });
    await updateWalletConnectOrigin(session.topic, true);
    removeAnsweredProposal(id);
    // The app is connected, also when an old session cannot be told.
    await Promise.allSettled(replacedTopics.map(disconnectWalletConnectSession));
  } finally {
    proposalsInFlight.delete(id);
  }
}

export async function rejectWalletConnectProposal(id: number): Promise<void> {
  await initializeWalletConnect();
  if (!walletKit) {
    return;
  }
  try {
    claimPendingProposal(id);
  } catch {
    // Unknown proposals need no answer; in-flight ones are answered by their owner.
    return;
  }
  try {
    await walletKit.rejectSession({
      id,
      reason: getSdkError("USER_REJECTED")
    });
    removeAnsweredProposal(id);
  } finally {
    proposalsInFlight.delete(id);
  }
}

function claimPendingRequest(id: number): DappSessionRequest {
  const pending = requests.find((entry) => entry.id === id);
  if (!pending) {
    throw new Error("WalletConnect request not found");
  }
  if (requestsInFlight.has(id)) {
    throw new Error("WalletConnect request is already being processed");
  }
  requestsInFlight.add(id);
  return pending;
}

function finishPendingRequest(id: number): void {
  requestsInFlight.delete(id);
  requests = requests.filter((entry) => entry.id !== id);
  emitChange();
}

async function trustApprovedRequest(
  pending: DappSessionRequest,
  trust: XianDappPolicyArgumentScope | undefined
): Promise<void> {
  const policy = trust ? await createPolicyForRequest(pending, trust) : null;
  if (policy) {
    await upsertTrustedDappPolicy(policy);
  }
}

const SENDING_METHODS = new Set(["xian_sendCall", "xian_sendTransaction"]);

/** The hash of the transaction that answered a request, if one was sent. */
function sentTransaction({ method }: DappSessionRequest["request"], result: unknown): string | undefined {
  if (!SENDING_METHODS.has(method)) return undefined;
  const submission = result as TransactionSubmission;
  return wasSent(submission) ? submission.txHash : undefined;
}

/** Does what the site asks and answers it. Resolves to the hash of the transaction this sent, if any. */
export async function approveWalletConnectRequest(
  id: number,
  options?: { trust?: XianDappPolicyArgumentScope }
): Promise<string | undefined> {
  await initializeWalletConnect();
  if (!walletKit) {
    throw new Error("WalletConnect project id is not configured");
  }
  const pending = claimPendingRequest(id);
  try {
    return await serveRequest(walletKit, pending, () => trustApprovedRequest(pending, options?.trust));
  } finally {
    finishPendingRequest(id);
  }
}

export async function rejectWalletConnectRequest(id: number): Promise<void> {
  await initializeWalletConnect();
  if (!walletKit) {
    return;
  }
  let pending: DappSessionRequest;
  try {
    pending = claimPendingRequest(id);
  } catch {
    // Unknown requests need no answer; in-flight ones are answered by their owner.
    return;
  }
  try {
    await respondWithError(walletKit, pending, "User rejected.");
  } finally {
    finishPendingRequest(id);
  }
}

/** A session belongs to the wallet that approved it: without that wallet nobody can answer it. */
async function endSessionsWithoutWallet(client: WalletKitClient): Promise<void> {
  const topics = Object.keys(client.getActiveSessions());
  const known = new Set((await loadWalletState())?.connectedOrigins);
  await Promise.allSettled(
    topics.filter((topic) => !known.has(wcOrigin(topic))).map(disconnectWalletConnectSession)
  );
}

/** Ends the sessions of a wallet that was removed or replaced. */
export async function endOrphanedSessions(): Promise<void> {
  await initializeWalletConnect();
  if (walletKit) await endSessionsWithoutWallet(walletKit);
}

export async function disconnectWalletConnectSession(topic: string): Promise<void> {
  await initializeWalletConnect();
  if (!walletKit) {
    return;
  }
  await walletKit.disconnectSession({
    topic,
    reason: getSdkError("USER_DISCONNECTED")
  });
  await updateWalletConnectOrigin(topic, false);
  emitChange();
}
