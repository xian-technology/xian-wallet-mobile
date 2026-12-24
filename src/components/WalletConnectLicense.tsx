import React, { useState } from "react";
import { WALLETCONNECT_LICENSE } from "../lib/walletconnect-license";
import { Row } from "./Row";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

const NOTICE = "Portions © 2025 Reown, Inc. All Rights Reserved";
/** One text per paragraph, without the Markdown marks. Links keep their underscores. */
const PARAGRAPHS = WALLETCONNECT_LICENSE.replace(/[*\\]|(?<![a-z0-9])_|_(?![a-z0-9])/gi, "").split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean);

/** The notice and license that Reown asks apps with its WalletConnect client to show. */
export function WalletConnectLicense() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row title="WalletConnect license" icon="file-text" leads="in" onPress={() => setOpen(true)} />
      <Sheet visible={open} title="WalletConnect license" message={NOTICE} onClose={() => setOpen(false)}>
        {PARAGRAPHS.map((text, index) => <Txt key={index} kind="note">{text}</Txt>)}
      </Sheet>
    </>
  );
}
