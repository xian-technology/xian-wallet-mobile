# xian-wallet-mobile

[![CI](https://github.com/xian-technology/xian-wallet-mobile/actions/workflows/validate.yml/badge.svg)](https://github.com/xian-technology/xian-wallet-mobile/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

`xian-wallet-mobile` is the Xian wallet for phones. It is an Expo and React Native
app, built for Android first with iOS supported. People use it to hold accounts,
send, receive and swap tokens, and approve what websites ask for through
WalletConnect.

The [user guide](https://docs.xian.technology/tools/xian-wallet-mobile) explains
the app screen by screen. The other wallets are
[`xian-wallet-browser`](https://github.com/xian-technology/xian-wallet-browser) and
[`xian-wallet-cli`](https://github.com/xian-technology/xian-wallet-cli).

## Overview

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

| Task | Screen | Notes |
| --- | --- | --- |
| Create or restore a wallet | `Setup` | from a new or existing recovery phrase, a private key or an encrypted backup |
| Lock and unlock | `Lock` | password, or biometrics with password fallback; locks itself after the time in **Settings → Auto-lock** (5 minutes unless changed, or never) |
| Receive | `Receive` | address and QR code, checked against the network's account policy |
| Send, also to names | `Send` | estimates chi, sends, refreshes balances |
| Swap tokens | `Trade` | uses the DEX contract `con_dex`, with slippage and deadline; asks to approve the token first when needed |
| See balances | `Home`, `TokenDetail` | live transfers of up to 16 shown tokens over one WebSocket, and a full read on return and every 30 seconds; unlisted tokens appear as "Found on your address" where the node keeps an index |
| Balance in another currency | `Home` | tap the XIAN balance; the price comes from the DEX pool with the network's dollar token, other currencies from `api.frankfurter.dev` |
| Activity | `Activity` | the history the network keeps, and what this device sent, with signed private payments |
| Pay and receive privately | `PrivatePayments` | native XIAN with one-time invoices; see [Private XIAN](#private-xian) |
| Names and pictures | `names/` screens | register, renew and show XSC-006 names |
| Connect websites | `Apps` | pair by QR code or `wc:` URI, approve exactly the scopes shown, disconnect sessions |
| Call any contract | `AdvancedTx` | loads the methods, checks the arguments, estimates chi |
| Networks | **Settings → Networks** | RPC and dashboard presets |
| Encrypted backup | **Settings → Encrypted backup** | share or save a file; import a file or pasted JSON |

## Quick Start

To use the wallet on Android, install the APK from the
[latest release](https://github.com/xian-technology/xian-wallet-mobile/releases).

To build it, you need Node.js and a sibling checkout of
[`xian-js`](https://github.com/xian-technology/xian-js). Android builds need Java 17
and an Android SDK. iOS builds need Xcode, and the app runs on iOS 16.4 or later.

```bash
cd ../xian-js
npm install
npm run build

cd ../xian-wallet-mobile
npm install
npm run start            # Expo dev server
npm run android          # build and run on a connected device or emulator
npm run ios              # build and run on the iOS simulator
```

Keep Metro running in one terminal and use a second one for tests or native
rebuilds.

## Connecting to a Local Node

Start a [localnet](https://github.com/xian-technology/xian-stack#quick-start), then
set the wallet's network preset to its RPC port (37000 by default). The address
depends on the device:

| Device | Host to use |
| --- | --- |
| iOS simulator | `http://127.0.0.1:<port>` |
| Android emulator | `http://10.0.2.2:<port>` |
| Phone | the LAN address of your computer, such as `http://192.168.1.50:<port>` |

The localnet listens on loopback only, so a phone needs a separate tunnel. The
default preset is `http://127.0.0.1:26657`. Set the expected chain ID even for a
local RPC proxy, because account security and Receive check it before they use the
network's account registry.

## Behavior to Know

**Reviews.** A simple send puts hex recipients into their lowercase form before the
review. Transfer, call and swap reviews are bound to their account and network; a
change needs a fresh review. Transfers and calls use `xian_vm_v2`; enter exact
amounts as decimal text.

**Lost replies.** If a transaction loses its reply, the wallet looks for a receipt
with the hash of what it signed. Without one the transaction stays pending and the
review cannot send again. Check Activity for the outcome. If you need another
transaction, choose **Edit** and review it again.

**Nonces.** Screens and WalletConnect share the SDK's automatic nonces for each
network, including the pause after an uncertain send.

### Private XIAN

**Send → Pay privately** and **Receive → Receive privately** pay and receive native
XIAN on a network with the private pool. The wallet asks
the node you selected, so turn it on with one you run or trust. A one-time invoice travels as an `.xmi` file or as text,
and both sides can compare its SHA-256 fingerprint. **Settings → Private XIAN** has
the balance, the encrypted backup, funding and withdrawals. The fee payer and the
time of a transaction are public. Keep the encrypted private wallet file and its
password in separate places. The
[private wallet guide](https://docs.xian.technology/tools/xian-wallet-mobile#private-xian)
covers fees, funding and recovery.

### Hybrid accounts

**Settings → Hybrid account keys** creates an account that signs with Ed25519 and
ML-DSA-65, enrolls an eligible existing address, rotates keys or recovers.

1. Save the encrypted master backup with a password of at least 12 characters, and
   reopen it, before you submit.
2. On a metered network, fund the displayed address with the transition fee only.
3. Check the status on the selected chain and activate the confirmed account. Keep
   the master offline.

An active credential can spend funds. Rotation and recovery both need the current
recovery credential from the master or recovery backup. On a strict network,
activate a hybrid account before you accept payments. When the node cannot be
reached, Receive shows the QR code with a notice that the address is not checked;
it hides the code only when the node refuses the address.

## Principles

- **The wallet is a product, not an SDK example.** UX, recovery, secure storage and
  approval flows live here.
- **Secrets stay encrypted on the device.** Mnemonics and private keys are encrypted
  before they reach AsyncStorage. The short-lived unlocked record in
  `expo-secure-store` contains only a version, public key, device-wrapped session
  key and expiry. Raw keys exist only in process memory, and an invalid session
  falls back to the locked state.
- **Password-protected storage.** Vaults and backups use AES-256-GCM with
  PBKDF2-SHA256 at 600,000 iterations. Readers accept 600,000 through 2,000,000 and
  check the encryption parameters before they derive a key.
- **Dapp authority is explicit.** WalletConnect grants exactly the methods shown for
  approval, on the active chain, and rechecks the session before every
  request. Signed messages are bound to the chain and account.
- **The SDK lives elsewhere.** Wire formats, RPC contracts and signing come from
  `xian-js`. Changes to them land there first.
- **Red means attention.** It is kept for signing and for what needs the user; other
  main actions are ink.
- **Independent releases.** The app ships on its own schedule.

## Key Directories

- `App.tsx`, `index.ts` — root component and Expo entrypoint
- `src/screens/` — one file per screen, with `settings/` and `names/`
- `src/navigation/` — stack and tab navigators
- `src/components/` — shared UI (`Screen`, `Card`, `Row`, `Button`, `Sheet`, …);
  screens are built from these and set no colours or fonts of their own
- `src/lib/` — the wallet logic
  - `wallet-context.tsx`, `wallet-controller.ts` — state, lock, accounts, networks
  - `storage.ts`, `preferences.ts`, `biometrics.ts`, `wallet-backup.ts` — storage,
    unlocking and backups
  - `rpc-client.ts`, `dex.ts` — node access and swaps
  - `walletconnect.ts`, `walletconnect-policy.ts`, `signing-policy.ts` — sessions
    and what a site may ask for
  - `tx-classify.ts`, `runtime-input.ts` — transaction classification and input
    checks
- `src/private/` — the private payment engine and its bridge
- `src/theme/` — light and dark palettes, type styles and the brand mark
- `modules/key-derivation/` — PBKDF2 from the system's own crypto; in JavaScript the
  600,000 rounds take a minute on a phone
- `modules/save-file/` — Android's own dialog to save a backup on the phone
- `android/`, `ios/` — native projects from Expo prebuild
- `docs/` — architecture and backlog

## Validation

```bash
npm install
npm run typecheck
npm run test
npm run audit:dependencies
```

CI and release builds fail on an npm advisory of any severity, development
dependencies included.

For a live check, set `XIAN_LIVE_SDK_RPC` to a disposable V2 node and
`XIAN_WALLET_TEST_FUNDING_KEY` to a funded development key, then run
`npm run test:live`. It sends a transfer and reads the recipient's balance after
finalization. For anything visible, also run the app on a device or emulator.

## Releases

`CHANGELOG.md` sets the next version and becomes the release notes. Pushing a
`vX.Y.Z` tag runs the release workflow. It checks that `package.json`,
`app.json` and the native version metadata match the tag, exports the Android
bundle, builds and signs the APK, and creates the GitHub Release with checksummed
artifacts. Running the workflow by hand is a rehearsal that publishes nothing.
Build outputs are not committed.

Every APK must be signed with the same release key, or Android refuses it as an
update. The workflow takes the key from the repository secrets
`XIAN_ANDROID_KEYSTORE_BASE64` (the PKCS12 file) and
`XIAN_ANDROID_KEYSTORE_PASSWORD`. Only the `sign` job sees them, and it runs no
dependency code. `scripts/sign-apk.sh` refuses any other certificate.

Build a release locally:

```bash
npx expo run:android --variant release   # Android
npx pod-install ios && npm run ios       # iOS, with Xcode
```

A local Gradle release build is signed when `XIAN_WALLET_UPLOAD_STORE_FILE`,
`XIAN_WALLET_UPLOAD_STORE_PASSWORD`, `XIAN_WALLET_UPLOAD_KEY_ALIAS` and
`XIAN_WALLET_UPLOAD_KEY_PASSWORD` are set, and unsigned otherwise. It never falls
back to the debug keystore.

## Related Docs

- [AGENTS.md](AGENTS.md) — guidance for AI agents and contributors
- [docs/README.md](docs/README.md) — index of internal docs
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components and runtime flow
- [docs/BACKLOG.md](docs/BACKLOG.md) — open work and follow-ups

## License

MIT, see [LICENSE](LICENSE). The WalletConnect client in the app is under the
WalletConnect Community License: Portions © 2025 Reown, Inc. All Rights Reserved.
The app shows its text under **Settings → WalletConnect license**;
`src/lib/walletconnect-license.ts` holds it, and a test compares it with the
installed version.
