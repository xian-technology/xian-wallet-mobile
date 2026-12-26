# Changelog

The headings set the next version, see the
[changelog rules](https://github.com/xian-technology/xian-meta/blob/main/docs/REPO_CONVENTIONS.md#changelog).
Earlier releases are on [GitHub](https://github.com/xian-technology/xian-wallet-mobile/releases).

## Unreleased

### Added

- After you approve a transaction for a site, the message links to it in the
  explorer.
- Private XIAN turns on with one tap. The profile of the node operator is only
  needed to restore while the node is offline.
- **Prepare for spending** helps when private XIAN is one single piece, which
  cannot be paid out alone.

### Changed

- Adding private XIAN is two guided steps, with the fee limit filled in and
  shown in XIAN. The wallet says before a payment when the public account cannot
  pay for it.
- A private withdrawal goes to your own account when you name no other.

### Fixed

- An amount like "1,000" is refused. The wallet read it as 1, while it shows a
  thousand the same way.
- A transaction you approved for a WalletConnect site can no longer be sent a
  second time after the app was closed before the site had its answer.
- **Approve** and **Connect** wait half a second, so a site cannot bring its
  question up right under a tap that was meant for something else.
- When an earlier transaction got lost, the app says what to do.
- A private payment that the node refuses no longer blocks private XIAN.
- Tapping anywhere on a message with a link opens the link.
- A new hybrid account is no longer called "Recovered account".
- **Lock wallet** locks at once, also while the node is slow, and a page that
  was still loading no longer opens the wallet again or brings back the network
  you left.
- The swap page no longer reloads all markets twice a minute, which blocked its
  button and hid messages. It follows your balances quietly.
- A transaction sent for a site is no longer reported as failed when only the
  answer to the site got lost. The site could have sent it again.
- A request from a site still shows when the node cannot be reached.
- A link that connects nothing no longer replaces the connection waiting for
  you to unlock.
- Importing a backup ends the connections of the wallet it replaces.
- **Receive** no longer says "account operation in progress" when the node is
  slow or comes back.
- Private XIAN no longer reports "Wallet changed before saving" when balances
  were updated at the same moment.
- **Contract call** reads arguments the contract calls `list[str]` or
  `dict[str, int]` as a list or dict. They were sent as plain text.
- The approval of a site's request shows its arguments also when one of them is
  a very large number. It showed "[object Object]" instead, and a site could
  bring that about. The review of your own contract calls had the same gap.
