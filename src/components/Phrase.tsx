import React from "react";
import { Pressable, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { RADIUS, themed, useColors } from "../theme";
import { Txt } from "./Txt";

/** The words of a recovery phrase, numbered: their order is part of the secret. */
export function Phrase({ phrase, onUncover }: { phrase: string; /** While given, the words stay covered. */ onUncover?: () => void }) {
  const styles = useStyles();
  const { ink } = useColors();
  if (onUncover) {
    return (
      <Pressable accessibilityRole="button" onPress={onUncover} style={styles.cover}>
        <Feather name="eye" size={24} color={ink} />
        <Txt kind="title">Show the words</Txt>
        <Txt kind="note" tone="muted" center>Make sure nobody can see your screen.</Txt>
      </Pressable>
    );
  }
  return (
    <View style={styles.words}>
      {phrase.trim().split(/\s+/).map((word, index) => (
        <View key={index} style={styles.word}>
          <Txt kind="mono" tone="muted" style={styles.number}>{index + 1}</Txt>
          <Txt kind="mono" style={styles.text}>{word}</Txt>
        </View>
      ))}
    </View>
  );
}

const useStyles = themed((colors) => ({
  cover: { alignItems: "center", justifyContent: "center", gap: 6, minHeight: 268, padding: 24, borderRadius: RADIUS, borderCurve: "continuous", backgroundColor: colors.sunken },
  words: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, minHeight: 268, alignContent: "flex-start" },
  word: { flexDirection: "row", alignItems: "center", gap: 8, width: "48.8%", minHeight: 38, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.sunken },
  number: { width: 20, fontSize: 11, textAlign: "right" },
  text: { fontSize: 14.5 }
}));
