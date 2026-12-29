"use client";

import ClientErrorScreen from "./components/ClientErrorScreen";

export default function GlobalError({ error, reset }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <ClientErrorScreen error={error} reset={reset} />
      </body>
    </html>
  );
}
