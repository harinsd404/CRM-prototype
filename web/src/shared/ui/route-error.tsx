"use client";

import { Button } from "./button";
import { ErrorText } from "./error-message";

const SERVER_FAILED = "서버에 연결하지 못했거나 화면을 그리지 못했습니다. 잠시 뒤 다시 시도해 주세요.";

export function routeErrorMessage(error: Error & { digest?: string }) {
  return error.digest ? `${SERVER_FAILED}\n오류 번호 ${error.digest}` : error.message || SERVER_FAILED;
}

export function RouteError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 pt-16">
      <div role="alert" className="space-y-4 rounded-xl border bg-white p-6 text-sm">
        <h1 className="font-semibold text-ink">문제가 생겼습니다</h1>
        <div className="text-danger-strong">
          <ErrorText message={routeErrorMessage(error)} />
        </div>
        <Button onClick={retry}>다시 시도</Button>
      </div>
    </main>
  );
}
