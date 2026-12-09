"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { confirmLeave, usePathname } from "@/shared/lib";

export function NavLink({ href, exact = false, className, children }: { href: string; exact?: boolean; className?: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={async (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        if (await confirmLeave()) router.push(href);
      }}
      className={className ?? (active ? "font-medium text-primary" : "text-gray-600 hover:text-gray-900")}
    >
      {children}
    </Link>
  );
}
