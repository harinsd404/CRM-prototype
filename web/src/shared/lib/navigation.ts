"use client";

import { usePathname as useNextPathname, useSearchParams as useNextSearchParams } from "next/navigation";

export function usePathname(): string {
  return useNextPathname() ?? "";
}

export function useSearchParams(): URLSearchParams {
  return useNextSearchParams() ?? new URLSearchParams();
}
