"use client";

import { useEffect } from "react";
import ClientErrorScreen from "./components/ClientErrorScreen";

export default function Error({ error, reset }) {
  useEffect(() => {
    console.error("DXB BOT SIGNALS route error:", error);
  }, [error]);

  return <ClientErrorScreen error={error} reset={reset} />;
}
