"use client";

import "@/app/styles/globals.css";
import { RouteError } from "@/shared/ui";

export default function GlobalError(props: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="ko">
      <body>
        <RouteError {...props} />
      </body>
    </html>
  );
}
