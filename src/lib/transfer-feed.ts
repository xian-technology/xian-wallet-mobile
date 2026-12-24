export interface ReceivedAmount {
  contract: string;
  amount: string;
}

/** A node takes 32 subscriptions on one connection, and a token needs two: what comes in and what goes out. */
const MAX_TOKENS = 16;
const RETRY_AFTER_MS = 10_000;

interface TransferMessage {
  id?: number;
  result?: { data?: { value?: { TxResult?: { result?: { events?: TxEvent[] } } } } };
}

interface TxEvent {
  type: string;
  attributes: Array<{ key: string; value: string }>;
}

/** The events of a transaction and the subscription it belongs to; null for anything else a node says. */
function parse(data: unknown): { id: number; events: TxEvent[] } | null {
  try {
    const { id, result } = JSON.parse(String(data)) as TransferMessage;
    const events = result?.data?.value?.TxResult?.result?.events;
    return id !== undefined && events ? { id, events } : null;
  } catch {
    return null;
  }
}

/** What others sent to `address`. What an own transaction brings, the user has just asked for. */
function received(events: TxEvent[], contract: string, address: string): ReceivedAmount[] {
  return events
    .filter(({ type }) => type === "Transfer")
    .map(({ attributes }) => Object.fromEntries(attributes.map(({ key, value }) => [key, value])))
    .filter((transfer) => transfer.contract === contract && transfer.to === address && transfer.signer !== address)
    .filter(({ amount }) => Number(amount) > 0)
    .map(({ amount }) => ({ contract, amount }));
}

/**
 * Calls back for every transfer of these tokens to or from `address`, with what
 * others sent. All on one connection: the SDK opens one per subscription.
 */
export function watchTransfers(
  rpcUrl: string,
  address: string,
  contracts: string[],
  onChange: (received: ReceivedAmount[]) => void
): () => void {
  const url = `${rpcUrl.replace(/^http/i, "ws").replace(/\/+$/, "")}/websocket`;
  const subscriptions = contracts.slice(0, MAX_TOKENS).flatMap((contract) => [
    { contract, side: "to" },
    { contract, side: "from" }
  ]);
  let socket: WebSocket;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const connect = () => {
    socket = new WebSocket(url);
    socket.onopen = () => {
      subscriptions.forEach(({ contract, side }, id) => {
        const query = `xian.event='Tx' AND Transfer.contract='${contract}' AND Transfer.${side}='${address}'`;
        socket.send(JSON.stringify({ jsonrpc: "2.0", id, method: "subscribe", params: { query } }));
      });
    };
    socket.onmessage = ({ data }) => {
      const transfer = parse(data);
      const subscription = transfer && subscriptions[transfer.id];
      if (!subscription) return;
      onChange(subscription.side === "to" ? received(transfer.events, subscription.contract, address) : []);
    };
    socket.onclose = () => {
      if (!stopped) retry = setTimeout(connect, RETRY_AFTER_MS);
    };
  };

  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    socket.close();
  };
}
