/*
 * The wallet speaks the language of xian.technology: ink on paper, Archivo set
 * wide, and one red seal. Red marks what is signed with the account and what
 * waits for the user; every other action is ink. Errors are rose, success jade.
 */
export interface Colors {
  bg: string;
  sunken: string;
  raised: string;
  ink: string;
  ink2: string;
  muted: string;
  line: string;
  line2: string;
  scrim: string;
  seal: string;
  sealText: string;
  sealSoft: string;
  ok: string;
  okSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
}

export const palettes: Record<"light" | "dark", Colors> = {
  light: {
    bg: "#fbfbfa",
    sunken: "#f2f2ef",
    raised: "#ffffff",
    ink: "#0d0d0f",
    ink2: "#33333a",
    muted: "#61616a",
    line: "rgba(13, 13, 15, 0.1)",
    line2: "rgba(13, 13, 15, 0.2)",
    scrim: "rgba(13, 13, 15, 0.38)",
    seal: "#d9311a",
    sealText: "#c92d15",
    sealSoft: "#fdece8",
    ok: "#17703f",
    okSoft: "#e6f3ec",
    warning: "#855300",
    warningSoft: "#fbf1dc",
    danger: "#ac1350",
    dangerSoft: "#fbe9f0"
  },
  dark: {
    bg: "#0b0b0d",
    sunken: "#151518",
    raised: "#1b1b1f",
    ink: "#f3f2ef",
    ink2: "#cfcec9",
    muted: "#9a9aa3",
    line: "rgba(255, 255, 255, 0.09)",
    line2: "rgba(255, 255, 255, 0.18)",
    scrim: "rgba(0, 0, 0, 0.62)",
    seal: "#e0341a",
    sealText: "#ff6a4a",
    sealSoft: "#2b1512",
    ok: "#5cc990",
    okSoft: "#12241a",
    warning: "#e3b34f",
    warningSoft: "#282012",
    danger: "#ff86a8",
    dangerSoft: "#2c141d"
  }
};

/** On the seal, and on the white a QR code needs: the same in both themes. */
export const PAPER = "#ffffff";
export const INK = "#0d0d0f";
