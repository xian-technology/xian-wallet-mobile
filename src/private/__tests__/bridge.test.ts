import { PrivateEngineBridge } from "../bridge";
const request = {
  version: 1 as const,
  op: "restore" as const,
  scope: {
    chain_id: "local",
    pool: "con_native_shielded_pool",
    pool_id: "a".repeat(64),
  },
  password: "pass",
};
it("only accepts matching framed local results and rejects an interrupted request", async () => {
  const parts: string[] = [];
  let id = "";
  const bridge = new PrivateEngineBridge((requestId, chunk) => {
    id = requestId;
    parts.push(chunk);
  });
  await expect(bridge.execute(request)).rejects.toThrow(/unavailable/);
  bridge.receive('{"ready":true}');
  const result = bridge.execute({ ...request, password: "x".repeat(90000) });
  expect(parts.length).toBeGreaterThan(1);
  expect(JSON.parse(parts.join("")).op).toBe("restore");
  bridge.receive(
    JSON.stringify({ id: "foreign", chunk: '{"ok":false}', end: true }),
  );
  bridge.receive(JSON.stringify({ id, chunk: '{"ok":', end: false }));
  bridge.receive(JSON.stringify({ id, chunk: "true}", end: true }));
  await expect(result).resolves.toEqual({ ok: true });
  const interrupted = bridge.execute(request);
  bridge.close();
  await expect(interrupted).rejects.toThrow(/closed/);
});
