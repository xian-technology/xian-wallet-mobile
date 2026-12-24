import React from "react";
import { View } from "react-native";
import { Button, type ButtonProps } from "./Button";
import { Sheet } from "./Sheet";

type DialogAction = Pick<ButtonProps, "title" | "onPress" | "variant" | "loading" | "disabled">;

export interface AppDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  children?: React.ReactNode;
  actions: DialogAction[];
  onRequestClose?: () => void;
}

/** A question that ends with one of its actions. */
export function AppDialog({ visible, title, message, children, actions, onRequestClose }: AppDialogProps) {
  const inRow = actions.length === 2;
  return (
    <Sheet
      visible={visible}
      title={title}
      message={message}
      onClose={onRequestClose}
      footer={
        <View style={{ flexDirection: inRow ? "row" : "column", gap: 10, marginTop: 4 }}>
          {actions.map((action) => (
            <Button key={action.title} {...action} style={inRow && { flex: 1 }} />
          ))}
        </View>
      }
    >
      {children}
    </Sheet>
  );
}

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmTitle: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}

export function ConfirmDialog({ visible, title, message, confirmTitle, onConfirm, onCancel, loading = false }: ConfirmDialogProps) {
  return (
    <AppDialog
      visible={visible}
      title={title}
      message={message}
      onRequestClose={loading ? undefined : onCancel}
      actions={[
        { title: "Cancel", onPress: onCancel, variant: "secondary", disabled: loading },
        { title: confirmTitle, onPress: onConfirm, variant: "danger", loading }
      ]}
    />
  );
}
