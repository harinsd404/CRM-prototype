import { LogoutButton } from "@/features/auth";
import { ConnectionBanner } from "./connection-banner";
import { Glossary } from "./glossary";
import { NavLink } from "./nav-link";

export function AppHeader({ username }: { username: string }) {
  return (
    <header className="sticky top-0 z-20 border-b bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-2.5 text-sm">
        <NavLink href="/runs" exact className="font-semibold text-ink">
          CRM 시안 생성
        </NavLink>
        <nav className="flex items-center gap-4">
          <NavLink href="/runs" exact>
            내 작업
          </NavLink>
          <NavLink href="/runs/new">새로 만들기</NavLink>
          <NavLink href="/feedback">피드백</NavLink>
          <NavLink href="/templates">템플릿</NavLink>
          <Glossary />
          <span className="text-gray-300">|</span>
          <span className="text-gray-500">{username}</span>
          <LogoutButton />
        </nav>
      </div>
      <ConnectionBanner />
    </header>
  );
}
