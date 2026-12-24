// Crypto polyfill must be first import
import "./src/lib/crypto-polyfill";

import React, { useEffect } from "react";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context";

import { AppRequests } from "./src/components/AppRequests";
import { watchWalletConnectLinks } from "./src/lib/walletconnect";
import { WalletProvider, useWallet } from "./src/lib/wallet-context";
import { AccountSwitcher } from "./src/components/AccountSwitcher";
import { Icon, type IconName } from "./src/components/Icon";
import { NetworkBadge } from "./src/components/NetworkBadge";
import { Working } from "./src/components/Screen";
import { Toast } from "./src/components/Toast";
import { SetupScreen } from "./src/screens/SetupScreen";
import { LockScreen } from "./src/screens/LockScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ManageAssetsScreen } from "./src/screens/ManageAssetsScreen";
import { SendScreen } from "./src/screens/SendScreen";
import { TradeScreen } from "./src/screens/TradeScreen";
import { ReceiveScreen } from "./src/screens/ReceiveScreen";
import { TokenDetailScreen } from "./src/screens/TokenDetailScreen";
import { AdvancedTxScreen } from "./src/screens/AdvancedTxScreen";
import { AppsScreen } from "./src/screens/AppsScreen";
import { PrivatePaymentsScreen } from "./src/screens/PrivatePaymentsScreen";
import { ActivityScreen } from "./src/screens/ActivityScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { AccountsScreen } from "./src/screens/settings/AccountsScreen";
import { AppearanceScreen } from "./src/screens/settings/AppearanceScreen";
import { AutoLockScreen } from "./src/screens/settings/AutoLockScreen";
import { BackupScreen } from "./src/screens/settings/BackupScreen";
import { ContactsScreen } from "./src/screens/settings/ContactsScreen";
import { CurrencyScreen } from "./src/screens/settings/CurrencyScreen";
import { NamesScreen } from "./src/screens/names/NamesScreen";
import { HybridKeysScreen } from "./src/screens/settings/HybridKeysScreen";
import { NetworkFormScreen, NetworksScreen } from "./src/screens/settings/NetworksScreen";
import { RemoveWalletScreen } from "./src/screens/settings/RemoveWalletScreen";
import { PrivateKeyScreen, RecoveryPhraseScreen } from "./src/screens/settings/SecretScreens";
import { lightTap } from "./src/lib/haptics";
import type { HomeTabParamList, RootStackParamList } from "./src/navigation/types";
import { fonts, useColors, useScheme } from "./src/theme";
import { fontAssets } from "./src/theme/typography";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<HomeTabParamList>();

const tabIcon = (name: IconName) => ({ color }: { color: string }) => <Icon name={name} size={21} color={color} />;

function HomeTabs() {
  const colors = useColors();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShadowVisible: false,
        headerTitleAlign: "left",
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { fontFamily: fonts.display, fontSize: 25, letterSpacing: -0.9, color: colors.ink },
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line },
        tabBarLabelStyle: { fontFamily: fonts.semiBold, fontSize: 11 },
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted
      }}
      screenListeners={{ tabPress: () => lightTap() }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarIcon: tabIcon("home"),
          headerTitle: () => <AccountSwitcher />,
          headerRight: () => <NetworkBadge />,
          headerRightContainerStyle: { paddingRight: 16 }
        }}
      />
      <Tab.Screen name="Activity" component={ActivityScreen} options={{ tabBarIcon: tabIcon("clock") }} />
      <Tab.Screen name="Apps" component={AppsScreen} options={{ tabBarIcon: tabIcon("grid") }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ tabBarIcon: tabIcon("settings") }} />
    </Tab.Navigator>
  );
}

function ToastOverlay() {
  const { toast, clearToast } = useWallet();
  return toast && <Toast {...toast} onDismiss={clearToast} />;
}

/** Beside the pages, not in one: iOS shows no dialog that belongs to a page in the background. */
function AppRequestsOverlay() {
  const { state } = useWallet();
  return !state.loading && state.hasWallet && state.unlocked ? <AppRequests /> : null;
}

function AppNavigator() {
  const { state } = useWallet();
  const colors = useColors();

  if (state.loading) {
    return <Working />;
  }

  if (!state.hasWallet || !state.unlocked) {
    return (
      <Stack.Navigator screenOptions={{ headerShown: false, animation: "fade" }}>
        {state.hasWallet
          ? <Stack.Screen name="Lock" component={LockScreen} />
          : <Stack.Screen name="Setup" component={SetupScreen} />}
      </Stack.Navigator>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        headerTitleAlign: "center",
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: fonts.semiBold, fontSize: 17 }
      }}
    >
      <Stack.Screen name="Main" component={HomeTabs} options={{ title: "Wallet", headerShown: false }} />
      <Stack.Screen name="PrivatePayments" component={PrivatePaymentsScreen} options={{ title: "Private XIAN" }} />
      <Stack.Screen name="Send" component={SendScreen} />
      <Stack.Screen name="Trade" component={TradeScreen} options={{ title: "Swap" }} />
      <Stack.Screen name="Receive" component={ReceiveScreen} />
      <Stack.Screen name="TokenDetail" component={TokenDetailScreen} options={{ title: "Asset" }} />
      <Stack.Screen name="ManageAssets" component={ManageAssetsScreen} options={{ title: "Manage assets" }} />
      <Stack.Screen name="AdvancedTx" component={AdvancedTxScreen} options={{ title: "Contract call" }} />
      <Stack.Screen name="Accounts" component={AccountsScreen} />
      <Stack.Screen name="Names" component={NamesScreen} />
      <Stack.Screen name="Contacts" component={ContactsScreen} />
      <Stack.Screen name="RecoveryPhrase" component={RecoveryPhraseScreen} options={{ title: "Recovery phrase" }} />
      <Stack.Screen name="PrivateKey" component={PrivateKeyScreen} options={{ title: "Private key" }} />
      <Stack.Screen name="Backup" component={BackupScreen} options={{ title: "Encrypted backup" }} />
      <Stack.Screen name="HybridKeys" component={HybridKeysScreen} options={{ title: "Hybrid account keys" }} />
      <Stack.Screen name="Networks" component={NetworksScreen} />
      <Stack.Screen
        name="NetworkForm"
        component={NetworkFormScreen}
        options={({ route }) => ({ title: route.params?.id ? "Edit network" : "Add network" })}
      />
      <Stack.Screen name="Appearance" component={AppearanceScreen} />
      <Stack.Screen name="AutoLock" component={AutoLockScreen} options={{ title: "Auto-lock" }} />
      <Stack.Screen name="Currency" component={CurrencyScreen} />
      <Stack.Screen name="RemoveWallet" component={RemoveWalletScreen} options={{ title: "Remove wallet" }} />
    </Stack.Navigator>
  );
}

function useNavigationTheme(): Theme {
  const colors = useColors();
  const base = useScheme() === "dark" ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: { primary: colors.ink, background: colors.bg, card: colors.bg, text: colors.ink, border: colors.line, notification: colors.seal }
  };
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const theme = useNavigationTheme();
  useEffect(() => watchWalletConnectLinks(), []);
  if (!fontsLoaded && !fontError) {
    return null;
  }
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <WalletProvider>
        <NavigationContainer theme={theme}>
          <StatusBar style="auto" />
          <AppNavigator />
          <AppRequestsOverlay />
          <ToastOverlay />
        </NavigationContainer>
      </WalletProvider>
    </SafeAreaProvider>
  );
}
