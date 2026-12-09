"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { writeRun } from "@/entities/run";
import { errorMessage } from "@/shared/api";
import { createRun, generateStep } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunInput } from "@/shared/api/generated/model";
import { showToast, splitError } from "@/shared/ui";

export function useCreateAndStartRun(onCreated?: () => void) {
  const client = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async (input: RunInput) => {
      const created = await createRun(input);
      try {
        return { run: await generateStep(created.id, "pod", { feedback: null }), startError: null };
      } catch (error) {
        return { run: created, startError: errorMessage(error) };
      }
    },
    onSuccess: ({ run, startError }) => {
      writeRun(client, run);
      onCreated?.();
      if (startError) showToast(`실행은 만들었지만 ① 생성을 시작하지 못했습니다. 다시 생성해 주세요. (${splitError(startError).summary})`);
      router.push(`/runs/${run.id}`);
    },
  });
}
