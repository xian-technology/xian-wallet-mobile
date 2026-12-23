import React, { useState } from "react";
import { normalizeXianRecipient } from "@xian-tech/client";
import { ConfirmDialog } from "../../components/AppDialog";
import { Empty } from "../../components/Banner";
import { Button, IconButton } from "../../components/Button";
import { Card } from "../../components/Card";
import { CODE_INPUT, Input } from "../../components/Input";
import { Group, Row } from "../../components/Row";
import { Screen } from "../../components/Screen";
import { AccountSeal } from "../../components/Seal";
import { isRecognizedXianRecipient } from "../../lib/runtime-input";
import { useTask } from "../../lib/use-task";
import { useWallet, type Contact } from "../../lib/wallet-context";

export function ContactsScreen() {
  const { state, setContacts } = useWallet();
  const { busy, run } = useTask();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [removing, setRemoving] = useState<Contact | null>(null);
  const [doubtful, setDoubtful] = useState(false);
  const recipient = normalizeXianRecipient(address);

  const add = async () => {
    const contact = { id: globalThis.crypto.randomUUID(), name: name.trim(), address: recipient };
    if (await run(() => setContacts([...state.contacts, contact]), "Contact saved.")) {
      setName("");
      setAddress("");
    }
    setDoubtful(false);
  };

  const remove = async () => {
    if (await run(() => setContacts(state.contacts.filter(({ id }) => id !== removing?.id)), "Contact removed.")) {
      setRemoving(null);
    }
  };

  return (
    <Screen>
      {state.contacts.length === 0 && (
        <Empty icon="book" title="No contacts yet">Save the addresses you send to, so you can pick them by name.</Empty>
      )}
      <Group>
        {state.contacts.map((contact) => (
          <Row
            key={contact.id}
            title={contact.name}
            note={contact.address}
            noteMono
            noteLines={3}
            lead={<AccountSeal address={contact.address} />}
            end={<IconButton icon="trash-2" label={`Remove ${contact.name}`} onPress={() => setRemoving(contact)} />}
          />
        ))}
      </Group>
      <Card title="New contact">
        <Input label="Name" value={name} onChangeText={setName} placeholder="e.g. Alice" />
        <Input {...CODE_INPUT} mono label="Address" value={address} onChangeText={setAddress} placeholder="Wallet address" />
        <Button title="Save contact" variant="secondary" loading={busy} disabled={!name.trim() || !address.trim()} onPress={() => (isRecognizedXianRecipient(recipient) ? void add() : setDoubtful(true))} />
      </Card>
      <ConfirmDialog
        visible={doubtful}
        title="Save this address?"
        message={`This is neither a Xian address nor a contract name: ${recipient}`}
        confirmTitle="Save anyway"
        loading={busy}
        onCancel={() => setDoubtful(false)}
        onConfirm={() => void add()}
      />
      <ConfirmDialog
        visible={removing != null}
        title={`Remove ${removing?.name ?? "contact"}?`}
        message="Only the name and address saved on this device are deleted."
        confirmTitle="Remove"
        loading={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}
