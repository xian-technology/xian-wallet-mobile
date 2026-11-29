import React, { useEffect, useRef, useState } from "react";
import { PrivateEngineBridge } from "./bridge";
const uri: string = require("../../.expo/private-engine/uri");

export function PrivateEngine({
  attach,
}: {
  attach: (value: PrivateEngineBridge | null) => void;
}) {
  const view = useRef<HTMLIFrameElement>(null);
  const [bridge] = useState(
    () =>
      new PrivateEngineBridge((id, chunk, end) =>
        view.current?.contentWindow?.postMessage([id, chunk, end], "*"),
      ),
  );
  useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (
        event.source !== view.current?.contentWindow ||
        typeof event.data !== "string"
      )
        return;
      bridge.receive(event.data);
      if (bridge.ready) attach(bridge);
    };
    window.addEventListener("message", handle);
    return () => {
      window.removeEventListener("message", handle);
      bridge.close();
      attach(null);
    };
  }, [attach, bridge]);
  return (
    <iframe
      ref={view}
      src={uri}
      sandbox="allow-scripts"
      title="Local private wallet engine"
      hidden
    />
  );
}
