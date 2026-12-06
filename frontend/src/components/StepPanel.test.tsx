import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../test/server";
import type { Option, PodContent, RunState } from "../types";
import StepPanel from "./StepPanel";

const podOption = (angle: string, pods: string[]): Option<"pod"> => ({
  angle,
  warnings: [],
  content: {
    target_summary: "요약",
    rationale: "근거",
    items: pods.map((pod) => ({ pod, layout: "L1", reason: "이유" })),
  } satisfies PodContent,
});

function makeRun(selected: number | null): RunState {
  return {
    id: "run-1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    input: {} as RunState["input"],
    steps: {
      pod: {
        slots: {
          main: {
            options: [podOption("안정감 중심", ["히어로"]), podOption("기능 중심", ["카메라"]), podOption("감성 중심", ["색상"])],
            selected,
            edited: null,
            pending: 0,
            stale: [],
          },
        },
      },
      copy: { slots: {} },
      image: { slots: {} },
    },
    html: null,
    job: null,
  };
}

describe("StepPanel 선택 흐름", () => {
  it("안을 고르면 서버에 선택을 보내고, 돌려받은 실행으로 onChange를 부른다", async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post("/api/runs/run-1/steps/pod/select", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...makeRun(1), updated_at: "2026-01-01T00:00:05Z" });
      }),
    );
    const onChange = vi.fn();
    render(<StepPanel step="pod" run={makeRun(null)} locked={false} onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: /2안.*기능 중심/ }));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(bodies).toEqual([{ slot: "main", index: 1, edited: null }]);
    expect(onChange.mock.calls[0][0].steps.pod.slots.main.selected).toBe(1);
  });

  it("이미 고른 안을 다시 눌러도 서버에 보내지 않는다", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      http.post("/api/runs/run-1/steps/pod/select", () => {
        requests += 1;
        return HttpResponse.json(makeRun(0));
      }),
    );
    const onChange = vi.fn();
    render(<StepPanel step="pod" run={makeRun(0)} locked={false} onChange={onChange} />);

    const chosen = screen.getByRole("button", { name: /1안.*안정감 중심/ });
    expect(chosen).toHaveAttribute("aria-pressed", "true");
    await user.click(chosen);

    expect(requests).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("선택 요청이 실패하면 오류 메시지를 보여 주고 onChange는 부르지 않는다", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("/api/runs/run-1/steps/pod/select", () => HttpResponse.json({ detail: "이미 끝난 실행입니다." }, { status: 409 })),
    );
    const onChange = vi.fn();
    render(<StepPanel step="pod" run={makeRun(null)} locked={false} onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: /3안.*감성 중심/ }));

    expect(await screen.findByText(/이미 끝난 실행입니다\./)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
