import { watchTransfers, type ReceivedAmount } from "../transfer-feed";

const ME = "a".repeat(64), BOB = "b".repeat(64);

class Socket {
  static all: Socket[] = [];
  sent: Array<{ id: number; method: string; params: { query: string } }> = [];
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: unknown }) => void;
  close = jest.fn(() => this.onclose?.());
  constructor(readonly url: string) { Socket.all.push(this); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  says(id: number, result: unknown) { this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", id, result }) }); }
}

const event = (contract: string, from: string, to: string, amount: string, signer = from, type = "Transfer") => ({
  type,
  attributes: Object.entries({ contract, signer, caller: signer, from, to, amount }).map(([key, value]) => ({ key, value }))
});
const tx = (...events: object[]) => ({ data: { type: "xian/event/Tx", value: { TxResult: { result: { events } } } } });

const original = global.WebSocket;
let changes: ReceivedAmount[][];
let stop: () => void;
const watch = (url = "http://127.0.0.1:26657", contracts = ["currency", "con_token"]) => {
  stop = watchTransfers(url, ME, contracts, (received) => changes.push(received));
  const socket = Socket.all.at(-1)!;
  socket.onopen?.();
  return socket;
};

beforeEach(() => {
  jest.useFakeTimers();
  Socket.all = [];
  changes = [];
  global.WebSocket = Socket as never;
});
afterEach(() => {
  stop();
  jest.useRealTimers();
  global.WebSocket = original;
});

it.each([
  ["http://127.0.0.1:26657", "ws://127.0.0.1:26657/websocket"],
  ["https://node.example/rpc/", "wss://node.example/rpc/websocket"]
])("asks %s on one connection for what comes and goes", (url, address) => {
  const socket = watch(url);
  expect(Socket.all).toHaveLength(1);
  expect(socket.url).toBe(address);
  expect(socket.sent.map(({ id, method, params }) => [id, method, params.query])).toEqual([
    [0, "subscribe", `xian.event='Tx' AND Transfer.contract='currency' AND Transfer.to='${ME}'`],
    [1, "subscribe", `xian.event='Tx' AND Transfer.contract='currency' AND Transfer.from='${ME}'`],
    [2, "subscribe", `xian.event='Tx' AND Transfer.contract='con_token' AND Transfer.to='${ME}'`],
    [3, "subscribe", `xian.event='Tx' AND Transfer.contract='con_token' AND Transfer.from='${ME}'`]
  ]);
});

it("asks for no more than a node takes", () => {
  const socket = watch(undefined, Array.from({ length: 40 }, (_, index) => `con_${index}`));
  expect(socket.sent).toHaveLength(32);
});

it("tells what somebody sent, once", () => {
  const socket = watch();
  socket.says(0, tx(event("currency", BOB, ME, "5"), event("con_token", BOB, ME, "7"), event("currency", BOB, "c", "9")));
  expect(changes).toEqual([[{ contract: "currency", amount: "5" }]]);
});

it.each([
  ["money that left", 1, event("currency", ME, BOB, "5")],
  ["what an own swap brought", 0, event("currency", "con_dex", ME, "5", ME)],
  ["an amount that is none", 0, event("currency", BOB, ME, "lots")],
  ["nothing at all", 0, event("currency", BOB, ME, "0")],
  ["another event of the token", 0, event("currency", BOB, ME, "5", BOB, "Approve")]
])("reports a change without a receipt for %s", (_what, id, entry) => {
  watch().says(id, tx(entry));
  expect(changes).toEqual([[]]);
});

it("tells once what came in with money going out", () => {
  const socket = watch(), both = tx(event("currency", ME, BOB, "5", BOB), event("currency", BOB, ME, "2"));
  socket.says(0, both);
  socket.says(1, both);
  expect(changes).toEqual([[{ contract: "currency", amount: "2" }], []]);
});

it("takes no answer, refusal or noise for a transfer", () => {
  const socket = watch();
  socket.says(0, {});
  socket.onmessage?.({ data: JSON.stringify({ id: 1, error: { code: -32602 } }) });
  socket.onmessage?.({ data: "not json" });
  socket.onmessage?.({ data: "null" });
  expect(changes).toEqual([]);
});

it("connects again after ten seconds, until it is stopped", () => {
  watch().onclose?.();
  jest.advanceTimersByTime(9_999);
  expect(Socket.all).toHaveLength(1);
  jest.advanceTimersByTime(1);
  expect(Socket.all).toHaveLength(2);

  stop();
  expect(Socket.all[1].close).toHaveBeenCalled();
  jest.advanceTimersByTime(60_000);
  expect(Socket.all).toHaveLength(2);
});

it("does not connect again when it is stopped while waiting", () => {
  watch().onclose?.();
  stop();
  jest.advanceTimersByTime(60_000);
  expect(Socket.all).toHaveLength(1);
});
