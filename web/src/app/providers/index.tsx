import type { ReactNode } from "react";
import { ConfirmHost, ToastHost } from "@/shared/ui";
import { QueryProvider } from "./query-provider";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <ConfirmHost />
      <ToastHost />
      {children}
    </QueryProvider>
  );
}
