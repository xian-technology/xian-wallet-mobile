import React, { useEffect, useMemo, useState } from "react";
import { Image, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";

import { ConfirmDialog } from "../components/AppDialog";
import { Banner, Empty } from "../components/Banner";
import { Button, IconButton } from "../components/Button";
import { CODE_INPUT, Input } from "../components/Input";
import { Enter } from "../components/motion";
import { Group, Row } from "../components/Row";
import { Screen } from "../components/Screen";
import { Sheet } from "../components/Sheet";
import { Txt } from "../components/Txt";
import { RADIUS, themed } from "../theme";
import { dayName, timeOfDay } from "../lib/activity-view";
import { useWallet } from "../lib/wallet-context";
import { removeTrustedDappPolicy } from "../lib/storage";
import {
  disconnectWalletConnectSession,
  extractWalletConnectUri,
  pairWalletConnectUri,
  type WalletConnectSessionSummary,
} from "../lib/walletconnect";
import { useWalletConnect } from "../lib/use-walletconnect";

function formatTimestamp(value: number): string {
  return new Date(value).toLocaleString();
}

function sessionNote({ url, topic, connectedAt }: WalletConnectSessionSummary): string {
  const site = url ?? shortTopic(topic);
  return connectedAt === undefined ? site : `${site}\nConnected: ${dayName(connectedAt)}, ${timeOfDay(connectedAt)}`;
}

function shortTopic(topic: string): string {
  return topic.length > 14 ? `${topic.slice(0, 8)}…${topic.slice(-4)}` : topic;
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

/** The way in for a phone that cannot scan the code: closed until asked for. */
function UriEntry({ busy, onPair }: { busy: boolean; onPair: (uri: string) => Promise<boolean> }) {
  const styles = useStyles();
  const [uri, setUri] = useState<string | null>(null);
  const close = () => setUri(null);
  if (uri === null) {
    return <Button title="Paste WalletConnect URI" variant="ghost" onPress={() => setUri("")} />;
  }
  const pair = async () => { if (await onPair(uri)) close(); };
  return (
    <Enter style={styles.connect}>
      <Input
        {...CODE_INPUT}
        mono
        label="WalletConnect URI"
        value={uri}
        onChangeText={setUri}
        placeholder="wc:..."
        end={<Button title="Paste" variant="secondary" small onPress={() => void Clipboard.getStringAsync().then(setUri)} />}
      />
      <View style={styles.answers}>
        <Button title="Cancel" variant="secondary" style={styles.answer} onPress={close} disabled={busy} />
        <Button title="Pair" style={styles.answer} onPress={() => void pair()} loading={busy} disabled={!uri.trim()} />
      </View>
    </Enter>
  );
}

export function AppsScreen() {
  const styles = useStyles();
  const { state, refresh, showToast } = useWallet();
  const [wcState, syncWalletConnectState] = useWalletConnect();
  const [busy, setBusy] = useState<string | null>(null);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [disconnecting, setDisconnecting] = useState<WalletConnectSessionSummary | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const policies = useMemo(
    () =>
      [...state.trustedDappPolicies].sort((left, right) =>
        policySessionName(left.origin, wcState.sessions).localeCompare(
          policySessionName(right.origin, wcState.sessions)
        )
      ),
    [state.trustedDappPolicies, wcState.sessions]
  );

  async function pairValue(value: string): Promise<boolean> {
    const pairingUri = extractWalletConnectUri(value);
    if (!pairingUri) {
      showToast("No WalletConnect URI found.", "warning");
      return false;
    }

    setBusy("pair");
    try {
      await pairWalletConnectUri(pairingUri);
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
              note={sessionNote(session)}
              noteLines={2}
              lead={<ConnectedAppIcon session={session} />}
              end={<IconButton icon="log-out" label={`Disconnect ${session.name}`} onPress={() => setDisconnecting(session)} />}
            />
          ))}
        </Group>
      )}

      {wcState.configured && (
        <View style={styles.connect}>
          <Button title="Scan QR" icon="maximize" onPress={() => void openScanner()} />
          <UriEntry busy={busy === "pair"} onPair={pairValue} />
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

    </Screen>
  );
}

const useStyles = themed((colors) => ({
  connect: { gap: 10 },
  answers: { flexDirection: "row", gap: 10 },
  answer: { flex: 1 },
  iconFrame: { width: 38, height: 38, borderRadius: 11, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.sunken },
  icon: { width: 38, height: 38 },
  iconPending: { position: "absolute", opacity: 0 },
  camera: { height: 320, borderRadius: RADIUS, overflow: "hidden" }
}));
