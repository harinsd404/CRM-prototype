"use client";

import { useRouter } from "next/navigation";
import { useSearchParams } from "@/shared/lib";
import { useState, type FormEvent } from "react";
import { useLogin } from "@/shared/api/generated/endpoints/auth/auth";
import { Button, ErrorText } from "@/shared/ui";

const fieldClass = "mt-1 w-full rounded-lg border bg-white p-2.5 text-sm";

function safeNext(next: string | null) {
  if (!next || !next.startsWith("/") || /[\\\s\p{Cc}]/u.test(next)) return "/runs";
  const url = new URL(next, "http://local");
  return url.origin === "http://local" && !url.pathname.startsWith("//") ? url.pathname + url.search + url.hash : "/runs";
}

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const login = useLogin({ mutation: { onSuccess: () => router.replace(next) } });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ data: { username, password } });
  };

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl border bg-white p-6">
      <div>
        <h1 className="text-lg font-semibold text-ink">CRM 시안 생성</h1>
        <p className="mt-1 text-sm text-gray-500">계정으로 로그인하세요.</p>
      </div>
      <label className="block">
        <span className="text-sm font-medium">아이디</span>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoFocus
          required
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="text-sm font-medium">비밀번호</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
          className={fieldClass}
        />
      </label>
      {login.error && (
        <div className="text-sm text-danger">
          <ErrorText message={login.error.message} />
        </div>
      )}
      <Button type="submit" variant="primary" disabled={login.isPending || login.isSuccess} className="w-full py-2.5">
        {login.isPending || login.isSuccess ? "확인 중…" : "로그인"}
      </Button>
    </form>
  );
}
