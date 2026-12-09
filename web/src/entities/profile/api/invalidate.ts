"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { getGetTemplateQueryKey, getListProfileVersionsQueryKey } from "@/shared/api/generated/endpoints/templates/templates";

const isFeedbackKey = (key: readonly unknown[]) => typeof key[0] === "string" && key[0].endsWith("/feedback");

export function useRefreshTemplateProfile() {
  const client = useQueryClient();
  return useCallback(
    (templateId: number) =>
      Promise.all([
        client.invalidateQueries({ queryKey: getGetTemplateQueryKey(templateId) }),
        client.invalidateQueries({ queryKey: getListProfileVersionsQueryKey(templateId) }),
        client.invalidateQueries({ predicate: (query) => isFeedbackKey(query.queryKey) }),
      ]),
    [client],
  );
}
