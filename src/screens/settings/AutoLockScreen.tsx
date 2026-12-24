import React from "react";
import { Banner } from "../../components/Banner";
import { Group, Row } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { AUTO_LOCK_CHOICES, type AutoLockMinutes } from "../../lib/preferences";
import { useWallet } from "../../lib/wallet-context";

export function autoLockLabel(minutes: AutoLockMinutes): string {
  if (minutes === null) return "Never";
  if (minutes === 60) return "After 1 hour";
  return `After ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function AutoLockScreen() {
  const { prefs, setAutoLock } = useWallet();
  return (
    <Screen>
      <Group title="Lock when not used">
        {AUTO_LOCK_CHOICES.map((minutes) => (
          <Row
            key={autoLockLabel(minutes)}
            title={autoLockLabel(minutes)}
            icon={minutes === null ? "unlock" : "clock"}
            selected={prefs.autoLockMinutes === minutes}
            onPress={() => void setAutoLock(minutes)}
          />
        ))}
      </Group>
      {prefs.autoLockMinutes === null && (
        <Banner tone="warning">
          The wallet stays open until you lock it yourself, even after a restart. Anyone who can open your phone can then send your funds.
        </Banner>
      )}
    </Screen>
  );
}
