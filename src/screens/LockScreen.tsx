import React, { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { AddressChip } from "../components/Address";
import { ConfirmDialog } from "../components/AppDialog";
import { Banner } from "../components/Banner";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Pulse } from "../components/motion";
import { Screen, useInsets } from "../components/Screen";
import { Seal, Watermark } from "../components/Seal";
import { Txt } from "../components/Txt";
import { removeWallet } from "../lib/remove-wallet";
import { useAppState } from "../lib/use-app-state";
import { useWallet } from "../lib/wallet-context";
import { errorTap, successTap } from "../lib/haptics";
import { getBiometricStatus } from "../lib/biometrics";
import { useColors } from "../theme";

const MAX_BIOMETRIC_UNLOCK_FAILURES = 5;

export function LockScreen() {
  const { state, refresh, controller } = useWallet();
  const { top } = useInsets();
  // Android shows no prompt for an app that is not in front, and never answers: the wallet would wait forever.
  const inFront = useAppState() === "active";
  const { bg } = useColors();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState("Biometric");
  const [biometricChecked, setBiometricChecked] = useState(false);
  const [biometricFailureCount, setBiometricFailureCount] = useState(0);
  const [passwordFallback, setPasswordFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const biometricAutoPromptedRef = useRef(false);
  const useBiometricOnly = biometricAvailable && !passwordFallback;
  // Whoever locks the wallet still looks at the phone: asked at once, their face would open it again.
  const waitsForTap = biometricFailureCount > 0 || controller?.lockedByHand() === true;

  useEffect(() => {
    let active = true;
    const loadBiometricState = async () => {
      if (!controller) {
        setBiometricChecked(true);
        return;
      }
      biometricAutoPromptedRef.current = false;
      setBiometricChecked(false);
      try {
        const [status, enabled] = await Promise.all([
          getBiometricStatus(),
          controller.isBiometricUnlockEnabled(),
        ]);
        if (!active) return;
        setBiometricLabel(status.label);
        setBiometricAvailable(status.available && enabled);
        setBiometricFailureCount(0);
        setPasswordFallback(false);
      } catch {
        if (active) {
          setBiometricAvailable(false);
        }
      } finally {
        if (active) {
          setBiometricChecked(true);
        }
      }
    };
    void loadBiometricState();
    return () => {
      active = false;
    };
  }, [controller]);

  const handleUnlock = async () => {
    if (!controller || !password) return;
    setLoading(true);
    setError(null);
    try {
      await controller.unlock(password);
      successTap();
      await refresh();
    } catch {
      errorTap();
      setError("That password is not right.");
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricUnlock = useCallback(async () => {
    if (!controller) return;
    setBiometricLoading(true);
    setError(null);
    try {
      await controller.unlockWithBiometrics();
      successTap();
      await refresh();
    } catch {
      errorTap();
      const nextFailureCount = biometricFailureCount + 1;
      setBiometricFailureCount(nextFailureCount);
      if (nextFailureCount >= MAX_BIOMETRIC_UNLOCK_FAILURES) {
        setPasswordFallback(true);
        setError(`${biometricLabel} unlock failed 5 times. Enter your password to unlock.`);
      } else {
        const remaining = MAX_BIOMETRIC_UNLOCK_FAILURES - nextFailureCount;
        setError(
          `${biometricLabel} unlock failed. ${remaining} ${remaining === 1 ? "attempt" : "attempts"} remaining before password unlock.`
        );
      }
    } finally {
      setBiometricLoading(false);
    }
  }, [biometricFailureCount, biometricLabel, controller, refresh]);

  useEffect(() => {
    if (
      !inFront ||
      !biometricChecked ||
      !useBiometricOnly ||
      waitsForTap ||
      biometricAutoPromptedRef.current ||
      biometricLoading
    ) {
      return;
    }

    biometricAutoPromptedRef.current = true;
    void handleBiometricUnlock();
  }, [biometricChecked, biometricLoading, handleBiometricUnlock, inFront, useBiometricOnly, waitsForTap]);

  const confirmRemoval = async () => {
    setRemoving(true);
    try {
      await removeWallet(controller);
      setConfirmRemove(false);
      await refresh();
    } finally {
      setRemoving(false);
    }
  };

  const waiting = !biometricChecked || (useBiometricOnly && biometricLoading);
  const askPassword = biometricChecked && !useBiometricOnly;
  const hint = () => {
    if (askPassword) return "Enter your password to unlock.";
    if (!biometricChecked) return "One moment…";
    return waitsForTap && !waiting ? "The wallet is locked." : `Confirm ${biometricLabel} to unlock.`;
  };
  const seal = <Seal size={76} />;

  return (
    <View style={{ flex: 1, overflow: "hidden", paddingTop: top, backgroundColor: bg }}>
      <Screen
        footer={
          <>
            {error && <Banner tone="danger">{error}</Banner>}
            {askPassword && (
              <>
                <Input
                  accessibilityLabel="Password"
                  secureTextEntry
                  autoFocus
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Password"
                  onSubmitEditing={handleUnlock}
                  returnKeyType="go"
                />
                <Button title="Unlock" keepsKeyboard onPress={handleUnlock} loading={loading} />
              </>
            )}
            {useBiometricOnly && waitsForTap && !waiting && (
              <Button title={biometricFailureCount > 0 ? `Try ${biometricLabel} again` : `Unlock with ${biometricLabel}`} onPress={() => void handleBiometricUnlock()} />
            )}
            {biometricChecked && useBiometricOnly && (
              <Button title="Use password" variant="secondary" onPress={() => setPasswordFallback(true)} />
            )}
            <Button title="Forgot your password?" variant="ghost" onPress={() => setConfirmRemove(true)} />
          </>
        }
      >
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16 }}>
          <Watermark size={420} style={{ top: -40, right: -150 }} />
          {waiting ? <Pulse>{seal}</Pulse> : seal}
          <Txt kind="display" style={{ marginTop: 8 }}>Xian Wallet</Txt>
          <Txt tone="muted" center>
            {hint()}
          </Txt>
          {state.publicKey && <AddressChip address={state.publicKey} />}
        </View>
      </Screen>
      <ConfirmDialog
        visible={confirmRemove}
        title="Start over?"
        message="Nobody can reset your password. You can remove this wallet and import it again with your recovery phrase, private key or backup file. Without one of them the funds are lost. Hybrid accounts and private XIAN come back only from a backup file."
        confirmTitle="Remove"
        loading={removing}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void confirmRemoval()}
      />
    </View>
  );
}
