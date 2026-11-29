import type {
  PrivateWalletPlatform,
  PrivatePaymentEngineResult,
} from "@xian-tech/client/matrict-product";

/** A request completes only on the local runtime's matching final reply. */
export class PrivateEngineBridge {
  ready = false;
  private pending?: {
    id: string;
    chunks: string[];
    accept: (result: PrivatePaymentEngineResult) => void;
    reject: (err: Error) => void;
  };
  constructor(
    private readonly send: (id: string, chunk: string, end: boolean) => void,
  ) {}
  readonly execute: PrivateWalletPlatform["execute"] = async (request) => {
    if (!this.ready || this.pending)
      throw Error("Private wallet engine is unavailable or busy");
    const id = globalThis.crypto.randomUUID(),
      source = JSON.stringify(request);
    return new Promise<PrivatePaymentEngineResult>((accept, reject) => {
      this.pending = { id, chunks: [], accept, reject };
      try {
        for (let offset = 0; offset < source.length; offset += 32768)
          this.send(
            id,
            source.slice(offset, offset + 32768),
            offset + 32768 >= source.length,
          );
      } catch {
        this.close();
      }
    });
  };
  receive(raw: string) {
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return;
    }
    if (value?.ready === true) {
      this.ready = true;
      return;
    }
    const pending = this.pending;
    if (!pending || value?.id !== pending.id) return;
    if (typeof value.error === "string") {
      this.pending = undefined;
      pending.reject(Error(value.error));
      return;
    }
    if (typeof value.chunk !== "string" || typeof value.end !== "boolean") {
      this.close();
      return;
    }
    pending.chunks.push(value.chunk);
    if (!value.end) return;
    this.pending = undefined;
    try {
      const result = JSON.parse(pending.chunks.join(""));
      if (typeof result?.ok !== "boolean")
        throw Error("Invalid private wallet engine reply");
      pending.accept(result);
    } catch {
      pending.reject(Error("Invalid private wallet engine reply"));
    }
  }
  close() {
    this.ready = false;
    this.pending?.reject(Error("Private wallet engine closed"));
    this.pending = undefined;
  }
}
