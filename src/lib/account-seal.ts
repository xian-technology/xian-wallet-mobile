export const SEAL_CELLS = 5;
const HALF = Math.ceil(SEAL_CELLS / 2);
/** Half of the independent cells are inked, so no address gets a blank or solid seal. */
const INKED = Math.round((SEAL_CELLS * HALF) / 2);

/** FNV-1a: spreads near-identical addresses to unrelated seals. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  }
  return value >>> 0;
}

/**
 * An account's carved seal: a mirrored 5×5 pattern derived from its address,
 * the same as in the browser wallet.
 * It helps to tell accounts apart at a glance; it never replaces the address.
 */
export function accountSealCells(address: string): boolean[][] {
  const inked = new Set(
    Array.from({ length: SEAL_CELLS * HALF }, (_, cell) => cell)
      .sort((a, b) => hash(`${address}:${a}`) - hash(`${address}:${b}`))
      .slice(0, INKED)
  );
  return Array.from({ length: SEAL_CELLS }, (_, row) =>
    Array.from({ length: SEAL_CELLS }, (_, column) =>
      inked.has(row * HALF + Math.min(column, SEAL_CELLS - 1 - column))
    )
  );
}

export function accountSealPath(address: string): string {
  return accountSealCells(address)
    .flatMap((row, y) => row.map((inked, x) => (inked ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
}
