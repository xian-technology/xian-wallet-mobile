import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Image, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";
import {
  parseXianDappAction,
  type XianDappPolicyArgumentScope
} from "@xian-tech/provider";

import { AppDialog, ConfirmDialog } from "../components/AppDialog";
import { Banner, Empty, type Tone } from "../components/Banner";
import { Button, IconButton } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { CODE_INPUT, Input } from "../components/Input";
import { Enter } from "../components/motion";
import { Group, Row, ToggleRow } from "../components/Row";
import { Screen } from "../components/Screen";
import { Sheet } from "../components/Sheet";
import { Txt } from "../components/Txt";
import { UnusedChiBanner } from "../components/UnusedChiBanner";
import { RADIUS, themed } from "../theme";
import { useWallet } from "../lib/wallet-context";
import { removeTrustedDappPolicy } from "../lib/storage";
import { revealHiddenCharacters } from "../lib/signing-policy";
import type { WalletConnectVerification } from "../lib/walletconnect-policy";
import {
  approveWalletConnectProposal,
  approveWalletConnectRequest,
  disconnectWalletConnectSession,
  extractWalletConnectUri,
  getWalletConnectState,
  initializeWalletConnect,
  openWalletConnectLinks,
  pairWalletConnectUri,
  rejectWalletConnectProposal,
  rejectWalletConnectRequest,
  subscribeWalletConnect,
  type DappSessionProposal,
  type DappSessionRequest,
  type WalletConnectRuntimeState,
  type WalletConnectSessionSummary,
} from "../lib/walletconnect";

function formatTimestamp(value: number): string {
  return new Date(value).toLocaleString();
}

function shortTopic(topic: string): string {
  return topic.length > 14 ? `${topic.slice(0, 8)}…${topic.slice(-4)}` : topic;
}

function requestTitle(request: DappSessionRequest): string {
  const action = parseXianDappAction(request.request);
  if (action?.contract && action.function) {
    return `${action.contract}.${action.function}`;
  }
  return request.request.method;
}

const HIDDEN_CHARACTERS_WARNING =
  "This request contains invisible or text-direction characters. They are shown as [U+XXXX] markers.";

function paramsText(params: unknown): string {
  try {
    return JSON.stringify(params ?? {}, null, 2);
  } catch {
    return String(params);
  }
}

function requestPayload(request: DappSessionRequest): { text: string; revealed: boolean } {
  return revealHiddenCharacters(paramsText(request.request.params));
}

function verificationNotice(verification: WalletConnectVerification | undefined): {
  text: string;
  tone: Tone;
} {
  const origin = verification?.origin ?? "an unknown site";
  switch (verification?.status) {
    case "verified":
      return { text: `Verified domain: ${origin}`, tone: "ok" };
    case "scam":
      return { text: `Known scam domain: ${origin}. Do not connect.`, tone: "danger" };
    case "mismatch":
      return {
        text: `Domain mismatch: this request came from ${origin}, not the site the app claims to be.`,
        tone: "danger",
      };
    default:
      return {
        text: "Unverified domain: WalletConnect could not confirm which site this is.",
        tone: "warning",
      };
  }
}

function VerificationNotice({ verification }: { verification?: WalletConnectVerification }) {
  const notice = verificationNotice(verification);
  return <Banner tone={notice.tone}>{notice.text}</Banner>;
}

function policySessionName(
  origin: string,
  sessions: WalletConnectSessionSummary[]
): string {
  if (!origin.startsWith("wc:")) {
    return origin;
  }
  const topic = origin.slice(3);
  return sessions.find((session) => session.topic === topic)?.name ?? shortTopic(topic);
}

function sessionInitial(session: WalletConnectSessionSummary): string {
  return (session.name.trim().charAt(0) || "?").toUpperCase();
}

function ConnectedAppIcon({ session }: { session: WalletConnectSessionSummary }) {
  const styles = useStyles();
  const [imageFailed, setImageFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  useEffect(() => {
    setImageFailed(false);
    setImageLoaded(false);
  }, [session.icon]);

  return (
    <View style={styles.iconFrame}>
      {!imageLoaded || imageFailed ? (
        <Txt kind="title">{sessionInitial(session)}</Txt>
      ) : null}
      {session.icon && !imageFailed ? (
        <Image
          source={{ uri: session.icon }}
          style={[styles.icon, imageLoaded ? null : styles.iconPending]}
          onLoad={() => setImageLoaded(true)}
          onError={() => setImageFailed(true)}
        />
      ) : null}
    </View>
  );
}

export function AppsScreen() {
  const styles = useStyles();
  const { state, refresh, showToast } = useWallet();
  const [wcState, setWcState] = useState<WalletConnectRuntimeState>(() =>
    getWalletConnectState()
  );
  const [uri, setUri] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [trustScope, setTrustScope] =
    useState<XianDappPolicyArgumentScope | null>(null);
  const [broadTrustRequest, setBroadTrustRequest] =
    useState<DappSessionRequest | null>(null);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [manualPairingVisible, setManualPairingVisible] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [disconnecting, setDisconnecting] = useState<WalletConnectSessionSummary | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const syncWalletConnectState = useCallback(() => {
    setWcState(getWalletConnectState());
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeWalletConnect(syncWalletConnectState);
    void initializeWalletConnect().then(syncWalletConnectState);
    return unsubscribe;
  }, [syncWalletConnectState]);

  useEffect(
    () => openWalletConnectLinks((error) => showToast(error instanceof Error ? error.message : String(error), "danger")),
    [showToast]
  );

  const activeProposal = wcState.proposals[0];
  const activeRequest = wcState.requests[0];
  const activePayload = activeRequest ? requestPayload(activeRequest) : null;

  useEffect(() => {
    setTrustScope(null);
    setBroadTrustRequest(null);
  }, [activeRequest?.id]);

  const policies = useMemo(
    () =>
      [...state.trustedDappPolicies].sort((left, right) =>
        policySessionName(left.origin, wcState.sessions).localeCompare(
          policySessionName(right.origin, wcState.sessions)
        )
      ),
    [state.trustedDappPolicies, wcState.sessions]
  );

  async function pasteUri(): Promise<void> {
    setUri(await Clipboard.getStringAsync());
  }

  async function pairValue(value: string): Promise<boolean> {
    const pairingUri = extractWalletConnectUri(value);
    if (!pairingUri) {
      showToast("No WalletConnect URI found.", "warning");
      return false;
    }

    setBusy("pair");
    try {
      await pairWalletConnectUri(pairingUri);
      setUri("");
      syncWalletConnectState();
      showToast("Pairing started.", "success");
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), "danger");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function pair(): Promise<void> {
    await pairValue(uri);
  }

  async function openScanner(): Promise<void> {
    const permission = cameraPermission?.granted
      ? cameraPermission
      : await requestCameraPermission();
    if (!permission.granted) {
      showToast("Camera access is needed to scan WalletConnect QR codes.", "warning");
      return;
    }
    setScanned(false);
    setScannerVisible(true);
  }

  async function handleBarcodeScanned(result: BarcodeScanningResult): Promise<void> {
    if (scanned) {
      return;
    }
    setScanned(true);
    const paired = await pairValue(result.data);
    if (paired) {
      setScannerVisible(false);
    } else {
      setScanned(false);
    }
  }

  async function approveProposal(proposal: DappSessionProposal): Promise<void> {
    setBusy(`proposal-${proposal.id}`);
    try {
      await approveWalletConnectProposal(proposal.id);
      await refresh();
      syncWalletConnectState();
      showToast("App connected.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBusy(null);
    }
  }

  async function rejectProposal(proposal: DappSessionProposal): Promise<void> {
    setBusy(`proposal-${proposal.id}`);
    try {
      await rejectWalletConnectProposal(proposal.id);
      syncWalletConnectState();
    } finally {
      setBusy(null);
    }
  }

  async function approveRequest(
    request: DappSessionRequest,
    scope: XianDappPolicyArgumentScope | null = trustScope,
    options: { confirmedBroad?: boolean } = {}
  ): Promise<void> {
    if (scope === "any" && !options.confirmedBroad) {
      setBroadTrustRequest(request);
      return;
    }
    setBusy(`request-${request.id}`);
    try {
      await approveWalletConnectRequest(request.id, {
        trust: scope ?? undefined
      });
      await refresh();
      syncWalletConnectState();
      setBroadTrustRequest(null);
      showToast("Request approved.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBusy(null);
    }
  }

  async function rejectRequest(request: DappSessionRequest): Promise<void> {
    setBusy(`request-${request.id}`);
    try {
      await rejectWalletConnectRequest(request.id);
      syncWalletConnectState();
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(session: WalletConnectSessionSummary): Promise<void> {
    setBusy(`disconnect-${session.topic}`);
    try {
      await disconnectWalletConnectSession(session.topic);
      await refresh();
      syncWalletConnectState();
      setDisconnecting(null);
      showToast("App disconnected.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBusy(null);
    }
  }

  async function revokePolicy(policyId: string): Promise<void> {
    setBusy(`policy-${policyId}`);
    try {
      await removeTrustedDappPolicy(policyId);
      await refresh();
      showToast("Auto-approval rule revoked.", "success");
    } finally {
      setBusy(null);
    }
  }

  const rejectActiveProposal = () => { if (activeProposal) void rejectProposal(activeProposal); };
  const rejectActiveRequest = () => { if (activeRequest) void rejectRequest(activeRequest); };
  const trustToggle = (scope: XianDappPolicyArgumentScope) => () => setTrustScope(trustScope === scope ? null : scope);

  return (
    <Screen>
      {!wcState.configured && (
        <Banner tone="warning">This build cannot connect to apps: it was made without a WalletConnect project ID.</Banner>
      )}

      {wcState.sessions.length === 0 ? (
        <Empty icon="grid" title="No connected apps">
          {wcState.configured ? "Open WalletConnect in an app and scan the code it shows." : "Apps you connect show up here."}
        </Empty>
      ) : (
        <Group title="Connected">
          {wcState.sessions.map((session) => (
            <Row
              key={session.topic}
              title={session.name}
              note={session.url ?? shortTopic(session.topic)}
              lead={<ConnectedAppIcon session={session} />}
              end={<IconButton icon="log-out" label={`Disconnect ${session.name}`} onPress={() => setDisconnecting(session)} />}
            />
          ))}
        </Group>
      )}

      {wcState.configured && (
        <View style={styles.connect}>
          <Button title="Scan QR" icon="maximize" onPress={() => void openScanner()} />
          {manualPairingVisible ? (
            <Enter style={styles.connect}>
              <Input
                {...CODE_INPUT}
                mono
                label="WalletConnect URI"
                value={uri}
                onChangeText={setUri}
                placeholder="wc:..."
                end={<Button title="Paste" variant="secondary" small onPress={() => void pasteUri()} />}
              />
              <Button title="Pair" variant="secondary" onPress={() => void pair()} loading={busy === "pair"} disabled={!uri.trim()} />
            </Enter>
          ) : (
            <Button title="Paste WalletConnect URI" variant="ghost" onPress={() => setManualPairingVisible(true)} />
          )}
        </View>
      )}

      <Group title={policies.length > 0 ? "Approved without asking" : undefined}>
        {policies.map((policy) => (
          <Row
            key={policy.id}
            title={policy.contract && policy.function ? `${policy.contract}.${policy.function}` : policy.label ?? "Rule for an app"}
            note={[
              `${policySessionName(policy.origin, wcState.sessions)} on ${policy.chainId}`,
              policy.argumentScope === "any" ? "Any arguments" : "These exact arguments",
              policy.expiresAt ? `Until ${formatTimestamp(policy.expiresAt)}` : "No expiry",
              policy.lastUsedAt && `Last used ${formatTimestamp(policy.lastUsedAt)}`
            ].filter(Boolean).join("\n")}
            noteLines={5}
            end={
              <Button
                title="Revoke"
                variant="secondary"
                small
                onPress={() => void revokePolicy(policy.id)}
                loading={busy === `policy-${policy.id}`}
              />
            }
          />
        ))}
      </Group>

      <Sheet visible={scannerVisible} title="Scan the code" message="Point the camera at the WalletConnect code of the app." onClose={() => setScannerVisible(false)}>
        {cameraPermission?.granted ? (
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={scanned ? undefined : (result) => void handleBarcodeScanned(result)}
          />
        ) : (
          <Banner tone="warning">The wallet may not use the camera.</Banner>
        )}
      </Sheet>

      <ConfirmDialog
        visible={disconnecting !== null}
        title={`Disconnect ${disconnecting?.name ?? "app"}?`}
        message="It can no longer see your address or ask you to sign. You can connect it again."
        confirmTitle="Disconnect"
        loading={busy === `disconnect-${disconnecting?.topic}`}
        onCancel={() => setDisconnecting(null)}
        onConfirm={() => { if (disconnecting) void disconnect(disconnecting); }}
      />

      <AppDialog
        visible={Boolean(activeProposal)}
        title={`Connect ${activeProposal?.name ?? "app"}?`}
        message="It will see your address and can ask you to sign. It cannot move funds without your approval."
        onRequestClose={rejectActiveProposal}
        actions={[
          { title: "Reject", variant: "secondary", onPress: rejectActiveProposal, disabled: busy != null },
          {
            title: "Connect",
            onPress: () => { if (activeProposal) void approveProposal(activeProposal); },
            loading: activeProposal ? busy === `proposal-${activeProposal.id}` : false
          }
        ]}
      >
        {activeProposal ? (
          <>
            <VerificationNotice verification={activeProposal.verification} />
            <Card>
              {activeProposal.url && <Fact label="Site" value={activeProposal.url} />}
              <Fact label="Networks" value={activeProposal.chains.join(", ")} mono />
              <Fact label="May ask for" value={activeProposal.methods.join(", ")} mono />
            </Card>
          </>
        ) : null}
      </AppDialog>

      <AppDialog
        visible={Boolean(activeRequest) && !broadTrustRequest}
        title="Approve request?"
        message={activeRequest ? `${activeRequest.sessionName} asks for your signature.` : undefined}
        onRequestClose={rejectActiveRequest}
        actions={[
          { title: "Reject", variant: "secondary", onPress: rejectActiveRequest, disabled: busy != null },
          {
            title: "Approve",
            variant: "sign",
            onPress: () => { if (activeRequest) void approveRequest(activeRequest); },
            loading: activeRequest ? busy === `request-${activeRequest.id}` : false
          }
        ]}
      >
        {activeRequest ? (
          <>
            <VerificationNotice verification={activeRequest.verification} />
            {activePayload?.revealed ? <Banner tone="danger">{HIDDEN_CHARACTERS_WARNING}</Banner> : null}
            <Card>
              <Fact label="Request" value={requestTitle(activeRequest)} mono />
              <Fact label="Method" value={activeRequest.request.method} mono />
              <Fact label="Network" value={activeRequest.chainId ?? "Active wallet network"} />
              {activeRequest.chi !== undefined && <Fact label="Chi limit" value={String(activeRequest.chi ?? "Not estimated")} />}
            </Card>
            {activeRequest.chi != null && activeRequest.chiEstimate ? (
              <UnusedChiBanner
                supplied={Number(activeRequest.chi)}
                estimate={activeRequest.chiEstimate}
                chiRate={activeRequest.chiRate ?? null}
              />
            ) : null}
            <Card title="What you sign">
              <Txt kind="mono" tone="ink2">{activePayload?.text}</Txt>
            </Card>
            {activeRequest.trustSuggestion ? (
              <Group title="Next time">
                <ToggleRow
                  title={activeRequest.trustSuggestion.label}
                  note={activeRequest.trustSuggestion.description}
                  on={trustScope === "exact"}
                  onToggle={trustToggle("exact")}
                />
                <ToggleRow
                  title={activeRequest.trustSuggestion.broadLabel}
                  note={activeRequest.trustSuggestion.broadDescription}
                  on={trustScope === "any"}
                  onToggle={trustToggle("any")}
                />
              </Group>
            ) : null}
          </>
        ) : null}
      </AppDialog>

      <AppDialog
        visible={Boolean(broadTrustRequest)}
        title="Enable broad auto-approval?"
        message={broadTrustRequest?.trustSuggestion?.broadWarning}
        onRequestClose={() => setBroadTrustRequest(null)}
        actions={[
          { title: "Cancel", variant: "secondary", onPress: () => setBroadTrustRequest(null), disabled: busy != null },
          {
            title: "Enable",
            variant: "danger",
            onPress: () => { if (broadTrustRequest) void approveRequest(broadTrustRequest, "any", { confirmedBroad: true }); },
            loading: broadTrustRequest ? busy === `request-${broadTrustRequest.id}` : false
          }
        ]}
      >
        {broadTrustRequest?.trustSuggestion ? <Txt kind="title">{broadTrustRequest.trustSuggestion.broadLabel}</Txt> : null}
      </AppDialog>
    </Screen>
  );
}

const useStyles = themed((colors) => ({
  connect: { gap: 10 },
  iconFrame: { width: 38, height: 38, borderRadius: 11, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.sunken },
  icon: { width: 38, height: 38 },
  iconPending: { position: "absolute", opacity: 0 },
  camera: { height: 320, borderRadius: RADIUS, overflow: "hidden" }
}));
