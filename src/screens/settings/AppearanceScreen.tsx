import React from "react";
import type { FeatherName } from "../../components/Button";
import { Group, Row, ToggleRow } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { useWallet } from "../../lib/wallet-context";
import { THEMES, type Theme } from "../../theme";

export const THEME_LABELS: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" };
const THEME_ICONS: Record<Theme, FeatherName> = { system: "smartphone", light: "sun", dark: "moon" };

export function AppearanceScreen() {
  const { prefs, updatePrefs } = useWallet();
  return (
    <Screen>
      <Group title="Theme">
        {THEMES.map((theme) => (
          <Row
            key={theme}
            title={THEME_LABELS[theme]}
            icon={THEME_ICONS[theme]}
            selected={prefs.theme === theme}
            onPress={() => void updatePrefs({ theme })}
          />
        ))}
      </Group>
      <Group title="Home">
        <ToggleRow
          title="Actions at the bottom"
          note="Send, Receive, Swap and Private stay within reach of your thumb"
          icon="arrow-down-circle"
          on={prefs.quickActionsPosition === "bottom"}
          onToggle={() => void updatePrefs({ quickActionsPosition: prefs.quickActionsPosition === "bottom" ? "top" : "bottom" })}
        />
        <ToggleRow
          title="Action labels"
          icon="type"
          on={!prefs.hideQuickActionLabels}
          onToggle={() => void updatePrefs({ hideQuickActionLabels: !prefs.hideQuickActionLabels })}
        />
      </Group>
    </Screen>
  );
}
