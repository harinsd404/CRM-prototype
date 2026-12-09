import type { ReactNode } from "react";
import { getMe } from "@/shared/api/generated/endpoints/auth/auth";
import { orLogin, serverRequestOptions } from "@/shared/server";
import { AppHeader } from "@/widgets/app-header";

export default async function MainLayout({ children }: { children: ReactNode }) {
  const me = await orLogin(getMe(await serverRequestOptions()));
  return (
    <div className="min-h-screen">
      <AppHeader username={me.username} />
      {children}
    </div>
  );
}
