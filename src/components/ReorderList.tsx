import React, { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { selectionTap } from "../lib/haptics";
import { useColors } from "../theme";
import { EASE, motionTime } from "./motion";

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Where a row lies while another one is dragged from one place to another. */
export function shiftWhileDragging(index: number, drag: { from: number; to: number } | null): -1 | 0 | 1 {
  if (!drag || index === drag.from) return 0;
  if (index > drag.from && index <= drag.to) return -1;
  if (index < drag.from && index >= drag.to) return 1;
  return 0;
}

const ROW_HEIGHT = 64;

interface ReorderListProps<T> {
  items: T[];
  keyOf: (item: T) => string;
  nameOf: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  onReorder: (from: number, to: number) => void;
  /** The page must not scroll under a row that is held. */
  onDragging: (dragging: boolean) => void;
}

/** Rows of one height that are put in order by their handles. */
export function ReorderList<T>({ items, keyOf, nameOf, renderItem, onReorder, onDragging }: ReorderListProps<T>) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const move = (from: number, to: number) => {
    if (to === from || to < 0 || to >= items.length) return;
    selectionTap();
    onReorder(from, to);
  };
  return (
    <View>
      {items.map((item, index) => (
        <DragRow
          key={keyOf(item)}
          name={nameOf(item)}
          shift={shiftWhileDragging(index, drag)}
          held={drag?.from === index}
          first={index === 0}
          onDrag={(rows) => {
            const to = Math.max(0, Math.min(items.length - 1, index + rows));
            setDrag((current) => (current?.from === index && current.to === to ? current : { from: index, to }));
            onDragging(true);
          }}
          onDrop={(rows) => {
            setDrag(null);
            onDragging(false);
            move(index, Math.max(0, Math.min(items.length - 1, index + rows)));
          }}
          onStep={(rows) => move(index, index + rows)}
        >
          {renderItem(item)}
        </DragRow>
      ))}
    </View>
  );
}

interface DragRowProps {
  name: string;
  shift: -1 | 0 | 1;
  held: boolean;
  first: boolean;
  onDrag: (rows: number) => void;
  onDrop: (rows: number) => void;
  onStep: (rows: number) => void;
  children: React.ReactNode;
}

function DragRow({ name, shift, held, first, children, ...handlers }: DragRowProps) {
  const colors = useColors();
  const y = useRef(new Animated.Value(0)).current;
  // The responder is made once; the handlers it calls are the latest ones.
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    if (held) return;
    Animated.timing(y, { toValue: shift * ROW_HEIGHT, duration: shift === 0 ? 0 : motionTime(180), easing: EASE, useNativeDriver: true }).start();
  }, [held, shift, y]);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        selectionTap();
        latest.current.onDrag(0);
      },
      onPanResponderMove: (_, { dy }) => {
        y.setValue(dy);
        latest.current.onDrag(Math.round(dy / ROW_HEIGHT));
      },
      onPanResponderRelease: (_, { dy }) => {
        y.setValue(0);
        latest.current.onDrop(Math.round(dy / ROW_HEIGHT));
      },
      onPanResponderTerminate: () => {
        y.setValue(0);
        latest.current.onDrop(0);
      }
    })
  ).current;

  return (
    <Animated.View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: ROW_HEIGHT,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.line,
        backgroundColor: held ? colors.sunken : colors.raised,
        zIndex: held ? 1 : 0,
        transform: [{ translateY: y }]
      }}
    >
      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Position of ${name}`}
        accessibilityActions={[{ name: "increment", label: "Move up" }, { name: "decrement", label: "Move down" }]}
        onAccessibilityAction={({ nativeEvent }) => latest.current.onStep(nativeEvent.actionName === "increment" ? -1 : 1)}
        style={{ width: 40, height: ROW_HEIGHT, alignItems: "center", justifyContent: "center" }}
      >
        <Feather name="menu" size={17} color={colors.muted} />
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Animated.View>
  );
}
