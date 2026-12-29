"use client";

import { useMemo, useState } from "react";

export default function ClientErrorScreen({ error, reset }) {
  const [copyStatus, setCopyStatus] = useState("");
  const details = useMemo(() => {
    const message = error?.message || "The application encountered an unknown client-side error.";
    const stack = error?.stack || "No JavaScript stack trace was provided by the browser.";
    const route = typeof window !== "undefined" ? window.location.pathname : "Unavailable";
    const browser = typeof navigator !== "undefined" ? navigator.userAgent : "Unavailable";
    return [
      "DXB BOT SIGNALS — CLIENT ERROR DIAGNOSTICS",
      "Time: " + new Date().toISOString(),
      "Route: " + route,
      "Browser: " + browser,
      "Error: " + message,
      "Digest: " + (error?.digest || "Not supplied"),
      "",
      "Stack trace:",
      stack
    ].join("\n");
  }, [error]);

  async function copyDetails() {
    try {
      if (!navigator.clipboard?.writeText) {
        setCopyStatus("Clipboard access is unavailable. Please take a screenshot of the details below.");
        return;
      }
      await navigator.clipboard.writeText(details);
      setCopyStatus("Error details copied. Paste them into your ChatGPT message.");
    } catch {
      setCopyStatus("Copy was blocked. Please take a screenshot of the details below.");
    }
  }

  return (
    <main style={{ minHeight: "100vh", padding: "24px 14px", background: "#080d18", color: "#e5e7eb", fontFamily: "Arial,Helvetica,sans-serif" }}>
      <section style={{ maxWidth: 820, margin: "0 auto", border: "1px solid #344256", borderRadius: 14, padding: 18, background: "#101a28" }}>
        <div style={{ color: "#e7bd62", fontSize: 11, fontWeight: 800, letterSpacing: 2 }}>DXB BOT SIGNALS · TEMPORARY DIAGNOSTICS</div>
        <h1 style={{ fontSize: 22, margin: "12px 0 8px" }}>A browser error stopped this page</h1>
        <p style={{ color: "#aab8c8", lineHeight: 1.55, fontSize: 14 }}>
          The details below help identify the failing frontend component. They are displayed on this device only and are not sent to a server.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 9, margin: "16px 0" }}>
          <button type="button" onClick={copyDetails} style={{ minHeight: 44, border: 0, borderRadius: 8, padding: "10px 14px", background: "#d8b66b", color: "#17130a", fontWeight: 800 }}>Copy error details</button>
          <button type="button" onClick={() => reset()} style={{ minHeight: 44, border: "1px solid #526174", borderRadius: 8, padding: "10px 14px", background: "#172334", color: "#e5e7eb", fontWeight: 700 }}>Try loading again</button>
        </div>
        {copyStatus ? <p role="status" style={{ color: "#8ce2b5", fontSize: 13 }}>{copyStatus}</p> : null}
        <div style={{ border: "1px solid #344256", borderRadius: 9, overflow: "hidden" }}>
          <div style={{ padding: "9px 11px", background: "#182538", color: "#d8b66b", fontSize: 12, fontWeight: 800 }}>ERROR MESSAGE AND STACK TRACE</div>
          <pre style={{ margin: 0, padding: 12, maxHeight: "52vh", overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#d7e0ea", fontSize: 12, lineHeight: 1.5 }}>{details}</pre>
        </div>
        <p style={{ color: "#91a1b5", fontSize: 12, lineHeight: 1.5, marginTop: 14 }}>Please copy these details and paste them into your ChatGPT conversation, or send a screenshot if copying is unavailable.</p>
      </section>
    </main>
  );
}
