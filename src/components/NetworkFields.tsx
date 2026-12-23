import React from "react";
import type { NetworkPreset } from "../lib/network-presets";
import { CODE_INPUT, Input } from "./Input";
import { Group, ToggleRow } from "./Row";

export interface NetworkDraft {
  name: string;
  rpcUrl: string;
  chainId: string;
  dashboardUrl: string;
  allowInsecureHttp: boolean;
}

export const EMPTY_NETWORK: NetworkDraft = { name: "", rpcUrl: "", chainId: "", dashboardUrl: "", allowInsecureHttp: false };

/** What is left empty is not set. */
export function networkFromDraft(draft: NetworkDraft): Omit<NetworkPreset, "id"> {
  return {
    name: draft.name.trim(),
    rpcUrl: draft.rpcUrl.trim(),
    chainId: draft.chainId.trim() || undefined,
    dashboardUrl: draft.dashboardUrl.trim() || undefined,
    allowInsecureHttp: draft.allowInsecureHttp
  };
}

export function NetworkFields({ draft, onChange }: { draft: NetworkDraft; onChange: (draft: NetworkDraft) => void }) {
  const change = (field: keyof NetworkDraft) => (value: string) => onChange({ ...draft, [field]: value });
  return (
    <>
      <Input label="Name" value={draft.name} onChangeText={change("name")} placeholder="e.g. Local node" />
      <Input {...CODE_INPUT} mono label="RPC URL" value={draft.rpcUrl} onChangeText={change("rpcUrl")} placeholder="https://…" keyboardType="url" />
      <Input {...CODE_INPUT} mono label="Expected chain ID" value={draft.chainId} onChangeText={change("chainId")} placeholder="Optional, e.g. xian-local-1" />
      <Input {...CODE_INPUT} mono label="Dashboard URL" value={draft.dashboardUrl} onChangeText={change("dashboardUrl")} placeholder="Optional, for the block explorer" keyboardType="url" />
      <Group>
        <ToggleRow
          title="Allow HTTP data transfers"
          note="Only for local or private nodes you trust"
          on={draft.allowInsecureHttp}
          onToggle={() => onChange({ ...draft, allowInsecureHttp: !draft.allowInsecureHttp })}
        />
      </Group>
    </>
  );
}
