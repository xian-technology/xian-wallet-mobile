import React from "react";
import { Group, Row } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { Txt } from "../../components/Txt";
import { FIAT_CURRENCIES, type FiatCurrency } from "../../lib/fiat";
import { useWallet } from "../../lib/wallet-context";

export function CurrencyScreen() {
  const { prefs, updatePrefs } = useWallet();
  return (
    <Screen>
      <Txt tone="muted">
        Tap your balance on Home to see it in this currency. The price comes from the DEX of your network, exchange rates from frankfurter.dev.
      </Txt>
      <Group>
        {(Object.keys(FIAT_CURRENCIES) as FiatCurrency[]).map((currency) => (
          <Row
            key={currency}
            title={FIAT_CURRENCIES[currency].name}
            note={currency}
            selected={prefs.fiatCurrency === currency}
            onPress={() => void updatePrefs({ fiatCurrency: currency })}
          />
        ))}
      </Group>
    </Screen>
  );
}
