/** Long enough to read what went wrong, or to press the link. */
export const toastTime = (tone: string, action?: unknown) => (action || tone === "danger" ? 6_000 : 3_000);
