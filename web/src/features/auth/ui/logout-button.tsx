"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useLogout } from "@/shared/api/generated/endpoints/auth/auth";
import { confirmLeave } from "@/shared/lib";

export function LogoutButton() {
  const router = useRouter();
  const client = useQueryClient();
  const logout = useLogout({
    mutation: {
      onSettled: () => {
        client.clear();
        router.replace("/login");
      },
    },
  });
  return (
    <button
      onClick={async () => (await confirmLeave()) && logout.mutate()}
      disabled={logout.isPending}
      className="text-gray-500 hover:text-gray-900"
    >
      로그아웃
    </button>
  );
}
