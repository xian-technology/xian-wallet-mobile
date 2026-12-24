# xian-wallet-mobile

`xian-wallet-mobile` is the official mobile wallet app for Xian. It is an
Expo / React Native app (Android first, iOS supported) that talks to Xian
nodes through `@xian-tech/client`. Hybrid accounts sign locally with Ed25519 and
ML-DSA-65. The platform secure store protects the wallet session key.

This repo is the *mobile product*. It depends on the `xian-js` SDK
workspace as a sibling checkout. The browser wallet product lives in the
sibling [`xian-wallet-browser`](../xian-wallet-browser) repo.

Transfers and contract calls target `xian_vm_v2`. Enter exact amounts as decimal
text. The trade screen uses the SDK's fixed-point quotes, compares balances
and allowances exactly, and displays the minimum amount included in the swap.

Public transfers and public receive addresses remain the default. **Send → Pay with private XIAN** opens a native-XIAN payment. **Receive → Receive private XIAN** creates a one-time invoice. Share its `.xmi` file or copy the complete invoice. The sender can open the same file and compare the SHA-256 fingerprint on review. The public fee payer and transaction timing are visible.

**Home → Private XIAN → Manage** holds the finalized balance, deposits, withdrawals and encrypted private wallet backup. Enable a profile for a validating node you trust. Deposits first require a public allowance for the exact amount, followed by a separately confirmed deposit. **Use existing exact allowance** checks a previously finalized approval. The optional fee estimate shares only a public allowance or revocation before signing. Transfers, deposits and withdrawals use a manual fee budget and keep the prepared transaction on the device until approval. Half of unused chi is charged, rounded down.

The wallet reads the transaction fee limit from the selected profile’s validating node before preparing and approving a private payment. Advanced contract calls and WalletConnect signatures for pool operations use the same network limit. If a reviewed budget exceeds it, enter a lower budget and review again.

Retain the encrypted private wallet file and its password separately. Recover with the original profile, then check the finalized balance. Pending approvals can check the original receipt or submit the same signed bytes. [Private wallet workflow](../xian-docs-web/tools/xian-wallet-mobile.md#private-xian)

## Product Shape

```mermaid
flowchart LR
  App["Expo app"] --> Screens["Wallet screens"]
  Screens --> Controller["Wallet controller"]
  Controller --> AsyncStorage["Encrypted wallet state"]
  Controller --> SecureStore["Unlocked session"]
  Controller --> Client["@xian-tech/client"]
  Client --> Node["Xian node"]
  Controller --> NetworkPresets["Network presets"]
  Activity["Activity and balances"] --> Client
  AdvancedTx["Advanced contract call"] --> Client
  Dapp["WalletConnect dapp"] --> WC["WalletConnect sessions"]
  WC --> Controller
```

## Quick Start

This repo consumes `@xian-tech/client` and `@xian-tech/dex` from the sibling `xian-js`
checkout. The expected local layout is:

```text
.../xian/
  xian-js/
  xian-wallet-mobile/
```

Build the SDK workspace first, then the mobile app:

```bash
cd ../xian-js
npm install
npm run build

cd ../xian-wallet-mobile
npm install
npm run start            # Expo dev server
npm run android          # build and run on a connected Android device or emulator
npm run ios              # build and run on the iOS simulator
```

## Product Workflows

Simple sends normalize hex public-key recipients to their spendable lowercase
spelling before review. Transfer, advanced-call and swap reviews are bound to
their account and network; a context change requires a fresh review. Screens
and WalletConnect share the SDK's automatic nonce owner for each immutable
network configuration, including nonce quarantine after an uncertain send.

Set the expected chain ID even when using a local RPC proxy. Account security
and Receive check it against the node before using its account registry.

If a public transfer, swap or advanced call loses its broadcast reply, the
wallet checks for a receipt using the hash of the signed transaction. A
missing receipt leaves the transaction pending and disables sending from
that review. Check Activity to confirm the original outcome. If another
transaction is needed, choose **Edit** and review it again.

The mobile wallet is a full wallet product, not a thin SDK demo. The current
app covers:

| Flow | Screen / layer | Notes |
| --- | --- | --- |
| Create or restore wallet | `Setup` | generates or restores mnemonic-backed wallet state |
| Lock / unlock | `Lock`, wallet controller | password unlock plus optional biometric unlock with password fallback; locks itself after the time set in Settings → Auto-lock (5 minutes unless changed, or never) |
| Receive funds | `Receive` | shows the public address and QR code |
| Send token transfer | `Send` | estimates chi, submits transfer, refreshes balances |
| Swap tokens | `Trade` | in-wallet DEX swap through `con_dex` with reserve-based quotes, slippage, deadline, and automatic approval |
| Inspect balances | `Home`, `TokenDetail` | reads token balances through `@xian-tech/client`; while the wallet is open and in front, one WebSocket to the node (`/websocket`) reports transfers of up to 16 shown tokens at once, and all balances are read on return and every 30 seconds; tokens the account holds but has not listed appear as "Found on your address", where the node keeps an index; a tap on the XIAN balance shows it in the currency chosen in Settings, by the DEX pool of XIAN and the network's dollar token (Settings → Networks). Rates for other currencies than the dollar come from `api.frankfurter.dev` |
| Review activity | `Activity` | shows the history the network keeps and what was sent from this device, including signed private payments |
| Manage networks | `Settings` → Networks | stores RPC / dashboard presets and switches active network |
| Advanced contract call | `AdvancedTx` | loads contract methods, validates kwargs JSON, estimates chi, sends tx |
| WalletConnect dapps | `Apps`, walletconnect lib | pair via QR or `wc:` URI, approve exactly the Xian scopes shown, enforce each live session request, ask whether a new connection of the same site replaces the earlier one, update balances once a site's transaction is through, and disconnect sessions |
| Encrypted backup | `Settings` → Encrypted backup, wallet-backup lib | export encrypted backup JSON via Share sheet; import a backup file or pasted JSON |

The default network preset points at `http://127.0.0.1:26657`, which is
convenient for local desktop testing but not always reachable from a device:

- iOS simulator usually reaches the Mac host through `http://127.0.0.1:26657`
- Android emulator usually needs `http://10.0.2.2:26657`
- physical devices need the host machine's LAN IP, for example
  `http://192.168.1.50:26657`

When testing against `xian-stack`, start the node first and then update the
wallet network preset to the reported RPC port (37000 by default). The
localnet listens on loopback. A physical device needs a separate tunnel.

```bash
cd ../xian-stack
make localnet-build
make localnet-init
make localnet-up
make localnet-status
```

For local development, keep Metro running in one terminal and use a second
terminal for tests or native rebuilds:

```bash
npm run start
npm run typecheck
npm run test
```

## Principles

- **Mobile-first product code.** The repo is a wallet app, not an SDK
  example. UX, recovery, secure storage, and approval flows live here.
- **Secrets stay encrypted on-device.** Mnemonics and private keys are
  encrypted before being stored in AsyncStorage. The short-lived unlocked
  record in `expo-secure-store` contains only a version, public key,
  device-wrapped session key, and expiry; raw private keys and mnemonics are
  decrypted only in process memory. Invalid or legacy raw-secret sessions fail
  closed to the locked state.
- **Password-protected storage.** Vaults and encrypted backups use AES-256-GCM
  with PBKDF2-SHA256 at 600,000 iterations. Readers accept work factors from
  600,000 through 2,000,000 and validate encryption parameters before deriving a key.
- **Dapp authority is explicit.** WalletConnect grants exactly the Xian
  methods and events shown for approval, on the active chain, and rechecks the
  live session method, chain, and account before every request.
  External message signatures use the versioned chain/account-bound Xian
  message envelope.
- **SDK lives elsewhere.** Wire formats, RPC contracts, and signing
  primitives live in `xian-js` and are consumed from
  `@xian-tech/client`. Changes to that contract land in `xian-js` first.
- **Expo + React Native.** The app uses React Navigation for navigation,
  `react-native-get-random-values` for native random bytes, and Noble crypto
  libraries for wallet encryption primitives.
- **Independent release cadence.** Mobile releases are shipped
  independently from `xian-js` and `xian-wallet-browser`.

## Key Directories

- `App.tsx`, `index.ts` — Expo entrypoint and root component.
- `src/screens/` — top-level screens: `Setup`, `Home`, `Send`, `Trade`,
  `Receive`, `Activity`, `Apps`, `Settings`, `ManageAssets`,
  `TokenDetail`, `AdvancedTx`, `Lock`.
- `src/screens/settings/` — one screen for each row in Settings.
- `src/navigation/` — React Navigation stack and tab navigators.
- `src/components/` — shared UI components. Screens are built from these
  (`Screen`, `Card`, `Row`, `Button`, `Sheet`, …) and set no colours or fonts of
  their own.
- `src/lib/` — wallet domain layer:
  - `wallet-context.tsx`, `wallet-controller.ts` — wallet state, lock /
    unlock, account selection, network switching.
  - `storage.ts`, `preferences.ts` — secure-store wrappers and user
    preferences.
  - `rpc-client.ts` — RPC client wired through `@xian-tech/client`.
  - `dex.ts` — DEX quoting and swap helpers for the Trade screen.
  - `walletconnect.ts`, `walletconnect-policy.ts`, `signing-policy.ts` —
    WalletConnect session handling, least-privilege namespace enforcement, and
    dapp request policy.
  - `biometrics.ts` — biometric unlock support.
  - `wallet-backup.ts` — encrypted backup parsing and validation.
  - `tx-classify.ts`, `runtime-input.ts` — transaction classification
    and input validation helpers.
  - `crypto-polyfill.ts`, `haptics.ts` — platform polyfills and haptic
    helpers.
- `src/theme/` — the light and dark palettes, type styles and the brand mark.
  Red is kept for signing and for what needs the user; other main actions are
  ink.
- `modules/key-derivation/` — PBKDF2 from the system's own crypto. In JavaScript
  the 600,000 rounds of a wallet password take a minute on a phone.
- `modules/save-file/` — Android's own dialog to save a backup on the phone. Its
  share sheet only sends files to other apps.
- `android/` — native Android project produced by Expo prebuild.
- `ios/` — native iOS project produced by Expo prebuild.
- `assets/` — app icons, splash images, fonts.
- `app.json` — Expo configuration.
- `docs/` — architecture and repo-local follow-ups.

## Validation

CI and tagged release builds fail if npm reports an advisory at any severity, including for development dependencies. Run the same check locally with `npm run audit:dependencies`.

```bash
npm install
npm run typecheck         # tsc --noEmit
npm run test              # Jest (jest-expo, react-test-renderer)
```

For a live RPC check, set `XIAN_LIVE_SDK_RPC` to a disposable V2 node and
`XIAN_WALLET_TEST_FUNDING_KEY` to a funded development key, then run
`npm run test:live`. The test submits a transfer through the mobile wallet
client and reads the recipient's balance after finalization.

For full mobile validation, run the Expo dev server and exercise the app
on a real device or emulator:

```bash
npm run start
npm run android
npm run ios
```

## Release Artifacts

- Pushing a `vX.Y.Z` tag runs the release workflow. It validates that
  `package.json`, `app.json`, and native version metadata match the tag, exports
  the Android bundle, builds and signs the APK, and creates the GitHub Release
  with checksummed artifacts.
- Running the workflow by hand is a rehearsal: it builds and signs everything
  and publishes nothing.
- Build outputs are not committed. APK, AAB, IPA, and other platform artifacts
  are local or CI release outputs only.
- Every APK must be signed with the same release key, or Android refuses it as an
  update. The workflow takes the key from the repository secrets
  `XIAN_ANDROID_KEYSTORE_BASE64` (the PKCS12 file) and
  `XIAN_ANDROID_KEYSTORE_PASSWORD`. Only the `sign` job sees them, and it runs no
  dependency code. `scripts/sign-apk.sh` refuses any other certificate.
- A local Gradle release build is signed when `XIAN_WALLET_UPLOAD_STORE_FILE`,
  `XIAN_WALLET_UPLOAD_STORE_PASSWORD`, `XIAN_WALLET_UPLOAD_KEY_ALIAS`, and
  `XIAN_WALLET_UPLOAD_KEY_PASSWORD` are set, and unsigned otherwise. It never
  falls back to the debug keystore.

Local Android build:

```bash
npm install
npm run typecheck
npm run test
npx expo run:android --variant release
```

Build the native iOS app locally with Xcode. The app requires iOS 16.4 or later.

```bash
npm install
npx pod-install ios
npm run ios
```

## Related Docs

- [`../xian-js/README.md`](../xian-js/README.md) — official JS / TS SDK consumed by this app
- [`../xian-wallet-browser/README.md`](../xian-wallet-browser/README.md) — browser wallet product workspace
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — mobile wallet component boundaries and runtime flow
- [docs/BACKLOG.md](docs/BACKLOG.md) — repo-local follow-ups

## License

MIT. The WalletConnect client in the app is under the WalletConnect Community
License: Portions © 2025 Reown, Inc. All Rights Reserved. The app shows its
text under Settings, WalletConnect license; `src/lib/walletconnect-license.ts`
holds it, and a test compares it with the installed version.

## Hybrid Xian accounts

In Settings, Hybrid account keys can create a native hybrid account, enroll an eligible existing address, rotate keys, or recover using an offline master backup. Save and reopen the encrypted master backup with a password of at least 12 characters before submission. Fund the displayed native address for the transition fee on metered networks. Check the status on the selected chain and activate the confirmed account. Keep the master offline. An active credential can spend funds. Rotation and recovery both require the current recovery credential from the encrypted master or recovery backup.

Receive verifies the selected address against the committed account policy before showing its QR code. When the node cannot be reached, the QR code is shown with a notice that the address is not checked; it stays hidden only when the node refuses the address. On a strict network, create or restore and activate a hybrid account before accepting payments. Use the address displayed during native creation only to prefund registration.
