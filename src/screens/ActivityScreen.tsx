import React, { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Banner, Empty, Pill, Statement, type Tone } from "../components/Banner";
import { Button } from "../components/Button";
import { Card, Fact } from "../components/Card";
import { Group, Row, RowIcon } from "../components/Row";
import { Screen, Working } from "../components/Screen";
import { Sheet } from "../components/Sheet";
import {
  activityFacts,
  activityReceipt,
  activityStatus,
  activitySubtitle,
  activityTime,
  failureMessage,
  groupByDay,
  isLocalUnindexed,
  otherArguments,
  type ActivityStatus
} from "../lib/activity-view";
import {
  activityNetworkKey,
  findActivityTx,
  loadLocalActivityTxs,
  mergeActivityTxs,
  reconcileActivityTx,
} from "../lib/local-activity";
import type { TxHistoryRecord } from "../lib/rpc-client";
import { classifyTx } from "../lib/tx-classify";
import { useWallet, type WalletContextValue } from "../lib/wallet-context";
import { useColors } from "../theme";

const STATUS_TONES: Record<ActivityStatus, Tone> = {
  Pending: "warning",
  Accepted: "warning",
  Finalized: "ok",
  Success: "ok",
  Failed: "danger"
};

function StatusPill({ tx }: { tx: TxHistoryRecord }) {
  const status = activityStatus(tx);
  return <Pill tone={STATUS_TONES[status]}>{status}</Pill>;
}

function ActivityRow({ tx, onPress }: { tx: TxHistoryRecord; onPress: () => void }) {
  const { label, icon } = classifyTx(tx);
  const time = activityTime(tx);
  return (
    <Row
      title={label}
      note={activitySubtitle(tx)}
      icon={icon}
      value={time === null ? undefined : new Date(time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
      // Only what is not simply done gets a mark in the list.
      end={STATUS_TONES[activityStatus(tx)] === "ok" ? undefined : <StatusPill tx={tx} />}
      onPress={onPress}
    />
  );
}

function TxDetail({ tx, explorer }: { tx: TxHistoryRecord; explorer: string | undefined }) {
  const { label, icon } = classifyTx(tx);
  const failure = failureMessage(tx);
  const facts = activityFacts(tx);
  const others = otherArguments(tx);
  return (
    <>
      <Statement lead={<RowIcon name={icon} />} title={label}><StatusPill tx={tx} /></Statement>
      {failure && <Banner tone="danger">{failure}</Banner>}
      {facts.length > 0 && <Card>{facts.map((fact) => <Fact key={fact.label} {...fact} value={fact.value!} />)}</Card>}
      {others.length > 0 && <Card title="Other arguments">{others.map((fact) => <Fact key={fact.label} {...fact} value={fact.value!} />)}</Card>}
      <Card title="Receipt">{activityReceipt(tx).map((fact) => <Fact key={fact.label} {...fact} value={fact.value!} />)}</Card>
      {explorer && (
        <Button
          title="View in explorer"
          icon="external-link"
          variant="secondary"
          onPress={() => void Linking.openURL(`${explorer}/explorer/tx/${encodeURIComponent(tx.tx_hash)}`)}
        />
      )}
    </>
  );
}

export function ActivityScreen() {
  const wallet = useWallet();
  const networkKey = activityNetworkKey(wallet.state);
  // An account or network change discards the previous view and its in-flight state.
  return <ScopedActivityScreen key={networkKey} wallet={wallet} networkKey={networkKey} />;
}

function ScopedActivityScreen({ wallet, networkKey }: {
  wallet: WalletContextValue;
  networkKey: string;
}) {
  const { state, rpc, activityRefreshRequest } = wallet;
  const colors = useColors();
  const [txs, setTxs] = useState<TxHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<TxHistoryRecord | null>(null);

  const address = state.publicKey ?? "";
  const refreshRequest = activityRefreshRequest?.networkKey === networkKey ? activityRefreshRequest : null;

  const fetchTxs = useCallback(async (extraLocalTxs: TxHistoryRecord[] = []): Promise<TxHistoryRecord[]> => {
    if (!address) return [];
    let storedLocalTxs: TxHistoryRecord[] = [];
    try {
      storedLocalTxs = await loadLocalActivityTxs(networkKey);
    } catch {
      storedLocalTxs = [];
    }
    const localTxs = mergeActivityTxs(
      [],
      [
        ...extraLocalTxs,
        ...storedLocalTxs
      ]
    );
    try {
      const results = await rpc.getTransactionHistory(address, 50, 0);
      const merged = mergeActivityTxs(results, localTxs);
      setTxs(merged);
      setLoadError(null);
      setLoadNotice(merged.some(isLocalUnindexed)
        ? "Recent submissions are shown from this device until indexed history catches up."
        : null);
      // Only indexed history can satisfy a poll for a local submission.
      return results;
    } catch {
      setTxs(localTxs);
      if (localTxs.length > 0) {
        setLoadError(null);
        setLoadNotice("Showing saved submissions only. Indexed history is unavailable on this network.");
      } else {
        setLoadError("Activity is unavailable on this network.");
        setLoadNotice(null);
      }
      return [];
    }
  }, [address, networkKey, rpc]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRefreshing(false);
    setTxs([]);
    setLoadError(null);
    setLoadNotice(null);
    setSelectedTx(null);
    fetchTxs().finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchTxs]);

  useFocusEffect(
    useCallback(() => {
      void fetchTxs();
    }, [fetchTxs])
  );

  useEffect(() => {
    if (!refreshRequest || !address) {
      return;
    }

    let cancelled = false;
    const localTxs = refreshRequest.localTx ? [refreshRequest.localTx] : [];
    const expectedHash = refreshRequest.localTx?.tx_hash;
    const delays = expectedHash ? [0, 750, 2_000, 5_000, 10_000] : [0];

    const poll = async () => {
      for (const delay of delays) {
        if (delay > 0) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        if (cancelled) {
          return;
        }
        const results = await fetchTxs(localTxs);
        if (cancelled || !expectedHash || findActivityTx(results, expectedHash)) {
          return;
        }
      }
    };

    void poll();

    return () => {
      cancelled = true;
    };
  }, [refreshRequest, address, fetchTxs]);

  useEffect(() => {
    setSelectedTx(current => reconcileActivityTx(current, txs));
  }, [txs]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchTxs();
    setRefreshing(false);
  };

  if (loading) {
    return <Working />;
  }

  const retry = <Button title="Retry" variant="secondary" small loading={refreshing} onPress={() => void handleRefresh()} />;

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.muted} colors={[colors.ink]} progressBackgroundColor={colors.raised} />}
    >
      {loadError && <Banner tone="danger" action={retry}>{loadError}</Banner>}
      {loadNotice && <Banner tone="warning" action={retry}>{loadNotice}</Banner>}
      {txs.length === 0 && !loadError && (
        <Empty icon="clock" title="Nothing here yet">What you send, swap or approve shows up here.</Empty>
      )}
      {groupByDay(txs).map(([day, entries]) => (
        <Group key={day} title={day}>
          {entries.map((tx) => <ActivityRow key={tx.tx_hash} tx={tx} onPress={() => setSelectedTx(tx)} />)}
        </Group>
      ))}
      <Sheet visible={selectedTx !== null} title="Transaction" onClose={() => setSelectedTx(null)}>
        {selectedTx && <TxDetail tx={selectedTx} explorer={state.dashboardUrl?.replace(/\/+$/, "")} />}
      </Sheet>
    </Screen>
  );
}
