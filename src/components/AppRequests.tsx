import React, { useEffect, useState } from "react";
import { parseXianDappAction, type XianDappPolicyArgumentScope } from "@xian-tech/provider";

import { AppDialog, type AppDialogProps } from "./AppDialog";
import { Banner, type Tone } from "./Banner";
import { Card, Fact } from "./Card";
import { Group, ToggleRow } from "./Row";
import { Txt } from "./Txt";
import { UnusedChiBanner } from "./UnusedChiBanner";
import { dayName, timeOfDay } from "../lib/activity-view";
import { jsonText } from "../lib/format";
import { revealHiddenCharacters } from "../lib/signing-policy";
import { transactionAction } from "../lib/transaction-notifications";
import { useWallet } from "../lib/wallet-context";
import type { WalletConnectVerification } from "../lib/walletconnect-policy";
import {
  approveWalletConnectProposal,
  approveWalletConnectRequest,
  onSiteTransactionSettled,
  openWalletConnectLinks,
  rejectWalletConnectProposal,
  rejectWalletConnectRequest,
  type DappSessionProposal,
  type DappSessionRequest,
  type WalletConnectSessionSummary,
} from "../lib/walletconnect";
import { useWalletConnect } from "../lib/use-walletconnect";

function requestTitle(request: DappSessionRequest): string {
  const action = parseXianDappAction(request.request);
  if (action?.contract && action.function) {
    return `${action.contract}.${action.function}`;
  }
  return request.request.method;
}

const HIDDEN_CHARACTERS_WARNING =
  "This request contains invisible or text-direction characters. They are shown as [U+XXXX] markers.";

function requestPayload(request: DappSessionRequest): { text: string; revealed: boolean } {
  return revealHiddenCharacters(jsonText(request.request.params ?? {}, 2));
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

const APPROVE_DELAY_MS = 500;

/** A site can bring its question up right under a tap, so a yes has to wait until it has been there for a moment. */
function useTooEarly(id?: number): boolean {
  const [ready, setReady] = useState<number>();
  useEffect(() => {
    const timer = setTimeout(() => setReady(id), APPROVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return ready !== id;
}

/** Runs one answer at a time, links to the transaction it sent, and tells why it failed. */
function useAnswer(sync: () => void) {
  const { state, refresh, showToast } = useWallet();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string | void>, done?: string): Promise<void> => {
    setBusy(true);
    try {
      const txHash = (await work()) ?? undefined;
      if (done) await refresh();
      sync();
      if (done) showToast(done, "success", { action: transactionAction(state.dashboardUrl, txHash) });
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), "danger");
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function EarlierConnections({ name, sessions }: { name: string; sessions: WalletConnectSessionSummary[] }) {
  if (sessions.length === 0) return null;
  const times = sessions.flatMap(({ connectedAt }) =>
    connectedAt === undefined ? [] : [`${dayName(connectedAt)}, ${timeOfDay(connectedAt)}`]);
  return <Banner tone="muted">{[`${name} is already connected.`, ...times].join("\n")}</Banner>;
}

function ConnectionFacts({ proposal, earlier }: { proposal: DappSessionProposal; earlier: WalletConnectSessionSummary[] }) {
  return (
    <>
      <VerificationNotice verification={proposal.verification} />
      <EarlierConnections name={proposal.name} sessions={earlier} />
      <Card>
        {proposal.url && <Fact label="Site" value={proposal.url} />}
        <Fact label="Networks" value={proposal.chains.join(", ")} mono />
        <Fact label="May ask for" value={proposal.methods.join(", ")} mono />
      </Card>
    </>
  );
}

interface ConnectionAnswers {
  earlier: WalletConnectSessionSummary[];
  busy: boolean;
  tooEarly: boolean;
  reject: () => void;
  connect: (replaced: WalletConnectSessionSummary[]) => () => void;
}

function connectionAnswers({ earlier, busy, tooEarly, reject, connect }: ConnectionAnswers): AppDialogProps["actions"] {
  const no = { title: "Reject", variant: "secondary", onPress: reject, disabled: busy } as const;
  if (earlier.length === 0) return [no, { title: "Connect", onPress: connect([]), loading: busy, disabled: tooEarly }];
  const one = earlier.length === 1;
  return [
    { title: one ? "Replace old connection" : "Replace old connections", onPress: connect(earlier), loading: busy, disabled: tooEarly },
    { title: one ? "Keep both" : "Keep all", variant: "secondary", onPress: connect([]), disabled: busy || tooEarly },
    no
  ];
}

interface ConnectionQuestionProps {
  proposal?: DappSessionProposal;
  sessions: WalletConnectSessionSummary[];
  sync: () => void;
}

/** Each browser has a connection of its own, so only the user knows whether an earlier one is still in use. */
function ConnectionQuestion({ proposal, sessions, sync }: ConnectionQuestionProps) {
  const { busy, run } = useAnswer(sync);
  const tooEarly = useTooEarly(proposal?.id);
  const reject = () => { if (proposal) void run(() => rejectWalletConnectProposal(proposal.id)); };
  const earlier = sessions.filter(({ url }) => url !== undefined && url === proposal?.url);
  const connect = (replaced: WalletConnectSessionSummary[]) => () => {
    if (proposal) void run(() => approveWalletConnectProposal(proposal.id, replaced.map(({ topic }) => topic)), "App connected.");
  };
  return (
    <AppDialog
      visible={proposal !== undefined}
      title={`Connect ${proposal?.name ?? "app"}?`}
      message="It will see your address and can ask you to sign. It cannot move funds without your approval."
      onRequestClose={reject}
      actions={connectionAnswers({ earlier, busy, tooEarly, reject, connect })}
    >
      {proposal && <ConnectionFacts proposal={proposal} earlier={earlier} />}
    </AppDialog>
  );
}

type TrustSuggestion = NonNullable<DappSessionRequest["trustSuggestion"]>;

interface TrustChoice {
  scope: XianDappPolicyArgumentScope | null;
  onChange: (scope: XianDappPolicyArgumentScope | null) => void;
}

function TrustToggles({ suggestion, scope, onChange }: TrustChoice & { suggestion: TrustSuggestion }) {
  const toggle = (value: XianDappPolicyArgumentScope) => () => onChange(scope === value ? null : value);
  return (
    <Group title="Next time">
      <ToggleRow title={suggestion.label} note={suggestion.description} on={scope === "exact"} onToggle={toggle("exact")} />
      <ToggleRow title={suggestion.broadLabel} note={suggestion.broadDescription} on={scope === "any"} onToggle={toggle("any")} />
    </Group>
  );
}

function SignatureFacts({ request, ...trust }: TrustChoice & { request: DappSessionRequest }) {
  const payload = requestPayload(request);
  return (
    <>
      <VerificationNotice verification={request.verification} />
      {payload.revealed && <Banner tone="danger">{HIDDEN_CHARACTERS_WARNING}</Banner>}
      <Card>
        <Fact label="Request" value={requestTitle(request)} mono />
        <Fact label="Method" value={request.request.method} mono />
        <Fact label="Network" value={request.chainId ?? "Active wallet network"} />
        {request.chi !== undefined && <Fact label="Chi limit" value={String(request.chi ?? "Not estimated")} />}
      </Card>
      {request.chi != null && request.chiEstimate && (
        <UnusedChiBanner supplied={Number(request.chi)} estimate={request.chiEstimate} chiRate={request.chiRate ?? null} />
      )}
      <Card title="What you sign">
        <Txt kind="mono" tone="ink2">{payload.text}</Txt>
      </Card>
      {request.trustSuggestion && <TrustToggles suggestion={request.trustSuggestion} {...trust} />}
    </>
  );
}

interface BroadTrustQuestionProps {
  suggestion?: TrustSuggestion;
  busy: boolean;
  onCancel: () => void;
  onEnable: () => void;
}

function BroadTrustQuestion({ suggestion, busy, onCancel, onEnable }: BroadTrustQuestionProps) {
  return (
    <AppDialog
      visible={suggestion !== undefined}
      title="Enable broad auto-approval?"
      message={suggestion?.broadWarning}
      onRequestClose={onCancel}
      actions={[
        { title: "Cancel", variant: "secondary", onPress: onCancel, disabled: busy },
        { title: "Enable", variant: "danger", onPress: onEnable, loading: busy }
      ]}
    >
      <Txt kind="title">{suggestion?.broadLabel}</Txt>
    </AppDialog>
  );
}

function SignatureQuestion({ request, sync }: { request?: DappSessionRequest; sync: () => void }) {
  const { busy, run } = useAnswer(sync);
  const tooEarly = useTooEarly(request?.id);
  const [scope, setScope] = useState<XianDappPolicyArgumentScope | null>(null);
  const [confirmingBroad, setConfirmingBroad] = useState(false);

  useEffect(() => {
    setScope(null);
    setConfirmingBroad(false);
  }, [request?.id]);

  const reject = () => { if (request) void run(() => rejectWalletConnectRequest(request.id)); };
  const sign = () => {
    if (request) void run(() => approveWalletConnectRequest(request.id, { trust: scope ?? undefined }), "Request approved.");
  };
  return (
    <>
      <AppDialog
        visible={request !== undefined && !confirmingBroad}
        title="Approve request?"
        message={request && `${request.sessionName} asks for your signature.`}
        onRequestClose={reject}
        actions={[
          { title: "Reject", variant: "secondary", onPress: reject, disabled: busy },
          { title: "Approve", variant: "sign", onPress: scope === "any" ? () => setConfirmingBroad(true) : sign, loading: busy, disabled: tooEarly }
        ]}
      >
        {request && <SignatureFacts request={request} scope={scope} onChange={setScope} />}
      </AppDialog>

      <BroadTrustQuestion
        suggestion={confirmingBroad ? request?.trustSuggestion : undefined}
        busy={busy}
        onCancel={() => setConfirmingBroad(false)}
        onEnable={sign}
      />
    </>
  );
}

/** The questions of apps about connections and signatures. They come up over every page. */
export function AppRequests() {
  const { showToast, refreshBalances, notifyActivityChanged } = useWallet();
  const [{ proposals, requests, sessions }, sync] = useWalletConnect();

  useEffect(() => onSiteTransactionSettled(() => {
    void refreshBalances();
    notifyActivityChanged();
  }), [refreshBalances, notifyActivityChanged]);

  useEffect(
    () => openWalletConnectLinks((error) => showToast(error instanceof Error ? error.message : String(error), "danger")),
    [showToast]
  );

  return (
    <>
      <ConnectionQuestion proposal={proposals[0]} sessions={sessions} sync={sync} />
      <SignatureQuestion request={requests[0]} sync={sync} />
    </>
  );
}
