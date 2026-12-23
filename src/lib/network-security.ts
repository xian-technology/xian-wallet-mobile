/** The RPC serves another chain than the active network was configured for. */
export class ChainMismatchError extends Error {
  constructor(served: string, configured: string) {
    super(`This node runs chain ${served}, but the network is set to ${configured}. Nothing was signed.`);
    this.name = "ChainMismatchError";
  }
}

export function requireConfiguredChain(served: string, expected?: string): string {
  if (expected && served !== expected) throw new ChainMismatchError(served, expected);
  return served;
}

function normalizeParsedHostname(hostname: string): string {
  const normalized = hostname.toLowerCase();
  return normalized.startsWith("[") && normalized.endsWith("]")
    ? normalized.slice(1, -1)
    : normalized;
}

export function isLoopbackHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = normalizeParsedHostname(url.hostname);
    return (
      url.protocol === "http:" &&
      (hostname === "localhost" ||
        hostname === "::1" ||
        /^127(?:\.\d{1,3}){3}$/.test(hostname))
    );
  } catch {
    return false;
  }
}

export function assertRpcTransportAllowed(
  rpcUrl: string,
  allowInsecureHttp: boolean | undefined
): void {
  let parsed: URL;
  try {
    parsed = new URL(rpcUrl);
  } catch {
    throw new TypeError("Enter the full address of a node, like http://127.0.0.1:26657.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError("The node address must start with http:// or https://.");
  }
  if (
    parsed.protocol === "http:" &&
    !allowInsecureHttp &&
    !isLoopbackHttpUrl(rpcUrl)
  ) {
    throw new Error(
      "HTTP RPC URLs are disabled for this network. Enable HTTP data transfers only for endpoints you trust."
    );
  }
}

/**
 * The RPC client options of the active network: whether it allows plain
 * HTTP, and the chain it was configured for (signatures for any other chain
 * are refused).
 */
export function rpcOptionsForState(state: {
  activeNetworkId?: string;
  networkPresets: Array<{ id: string; allowInsecureHttp?: boolean; chainId?: string }>;
}): { allowInsecureHttp: boolean; expectedChainId: string | undefined } {
  const preset = state.networkPresets.find((entry) => entry.id === state.activeNetworkId);
  return {
    allowInsecureHttp: preset?.allowInsecureHttp === true,
    expectedChainId: preset?.chainId || undefined,
  };
}
