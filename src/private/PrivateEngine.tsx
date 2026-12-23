import React, { useEffect, useRef, useState } from "react";
import { DomWebView, type DomWebViewRef } from "@expo/dom-webview";
import { PrivateEngineBridge } from "./bridge";
const uri: string = require("../../.expo/private-engine/uri");

export function PrivateEngine({
  attach,
}: {
  attach: (value: PrivateEngineBridge | null) => void;
}) {
  const view = useRef<DomWebViewRef>(null);
  const [bridge] = useState(
    () =>
      new PrivateEngineBridge((id, chunk, end) => {
        const args = [id, chunk, end].map((x) => JSON.stringify(x)).join(",");
        if (!view.current) throw Error("Private wallet engine closed");
        view.current.injectJavaScript(
          "globalThis.xianPrivateChunk(" + args + ");true;",
        );
      }),
  );
  useEffect(
    () => () => {
      bridge.close();
      attach(null);
    },
    [attach, bridge],
  );
  const disconnect = () => {
    bridge.close();
    attach(null);
  };
  return (
    <DomWebView
      ref={view}
      source={{ uri }}
      // Out of the page's layout and all but clear: it has nothing to show.
      containerStyle={{ position: "absolute", width: 1, height: 1, flex: 0, opacity: 0.01 }}
      style={{ width: 1, height: 1 }}
      pointerEvents="none"
      accessible={false}
      useExpoModulesBridge={false}
      webviewDebuggingEnabled={false}
      onContentProcessDidTerminate={disconnect}
      onRenderProcessGone={disconnect}
      onMessage={({ nativeEvent }) => {
        if (nativeEvent.url !== uri) return;
        bridge.receive(nativeEvent.data);
        if (bridge.ready) attach(bridge);
      }}
    />
  );
}
