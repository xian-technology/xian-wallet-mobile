import type { TextStyle } from "react-native";

/** Static cuts of the website's variable fonts; the weight is in the family. */
export const fontAssets = {
  "Archivo-Regular": require("../../assets/fonts/Archivo-Regular.ttf"),
  "Archivo-SemiBold": require("../../assets/fonts/Archivo-SemiBold.ttf"),
  "Archivo-Display": require("../../assets/fonts/Archivo-Display.ttf"),
  "JetBrainsMono-Medium": require("../../assets/fonts/JetBrainsMono-Medium.ttf")
};

export const fonts = {
  regular: "Archivo-Regular",
  semiBold: "Archivo-SemiBold",
  display: "Archivo-Display",
  mono: "JetBrainsMono-Medium"
} as const satisfies Record<string, keyof typeof fontAssets>;

export const type = {
  hero: { fontFamily: fonts.display, fontSize: 44, letterSpacing: -1.9 },
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 35, letterSpacing: -1.1 },
  heading: { fontFamily: fonts.display, fontSize: 19, lineHeight: 24, letterSpacing: -0.5 },
  title: { fontFamily: fonts.semiBold, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 22 },
  note: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 18.5 },
  label: { fontFamily: fonts.semiBold, fontSize: 13.5, lineHeight: 18 },
  mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 19, letterSpacing: -0.3 }
} as const satisfies Record<string, TextStyle>;
