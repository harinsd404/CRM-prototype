"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

export function useRefreshFeedback() {
  const client = useQueryClient();
  return useCallback(
    () =>
      client.invalidateQueries({
        predicate: (query) => typeof query.queryKey[0] === "string" && query.queryKey[0].endsWith("/feedback"),
      }),
    [client],
  );
}
