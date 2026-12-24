import { useCallback, useEffect, useState } from "react";
import { FiatProblem, formatFiat, loadDollarRate, loadXianDollars } from "./fiat";
import { useWallet } from "./wallet-context";

/** What one XIAN costs in the user's currency, kept up to date while they see it: null could not be loaded. */
function useXianPrice() {
  const { state, rpc, prefs } = useWallet();
  const { showFiat, fiatCurrency: currency } = prefs;
  const dollarToken = state.networkPresets.find(({ id }) => id === state.activeNetworkId)?.dollarToken;
  const key = JSON.stringify([state.activeNetworkId, dollarToken, currency]);
  const [found, setFound] = useState<{ key: string; price: number | null }>();

  const load = useCallback(async () => {
    if (!dollarToken) throw new FiatProblem(`To see ${currency}, set a dollar token for this network in Settings → Networks.`);
    const [dollars, rate] = await Promise.all([loadXianDollars(rpc, dollarToken), loadDollarRate(currency)]);
    return dollars * rate;
  }, [currency, dollarToken, rpc]);

  // New balances come with every refresh: the price follows them.
  useEffect(() => {
    if (!showFiat) return;
    let current = true;
    load().catch(() => null).then((price) => {
      if (current) setFound({ key, price });
    });
    return () => { current = false; };
  }, [key, load, showFiat, state.assetBalances]);

  const reload = async () => setFound({ key, price: await load() });
  return { price: found?.key === key ? found.price : undefined, reload };
}

/** The XIAN balance in the user's currency while they want to see it so; null shows XIAN. */
export function useFiatBalance() {
  const { state, prefs, updatePrefs, showToast } = useWallet();
  const { showFiat, fiatCurrency: currency } = prefs;
  const { price, reload } = useXianPrice();
  const shown = showFiat && price !== null;

  const toggle = async () => {
    if (shown) return updatePrefs({ showFiat: false });
    try {
      await reload();
      await updatePrefs({ showFiat: true });
    } catch (error) {
      showToast(error instanceof FiatProblem ? error.message : "The price of XIAN could not be loaded.", "warning");
    }
  };

  const value = price == null ? "…" : `≈ ${formatFiat(state.assetBalances.currency, price, currency)}`;
  return { fiat: shown ? { value, unit: currency } : null, currency, toggle };
}
