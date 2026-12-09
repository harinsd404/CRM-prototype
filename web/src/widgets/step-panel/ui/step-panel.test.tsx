import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { getGetRunQueryKey } from "@/shared/api/generated/endpoints/runs/runs";
import type { PodStepOption, RunState } from "@/shared/api/generated/model";
import { renderWithQuery } from "@/shared/test/render";
import { server } from "@/shared/test/server";
import { StepPanel } from "./step-panel";

const podOption = (angle: string, pods: string[]): PodStepOption => ({
  angle,
  warnings: [],
  content: {
    target_summary: "요약",
    rationale: "근거",
    items: pods.map((pod) => ({ pod, layout: "L1", reason: "이유" })),
  },
});

function makeRun(selected: number | null, patch: Partial<RunState> = {}): RunState {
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
            kept_edits: {},
            pending: 0,
            stale: [],
            failures: [],
          },
        },
      },
      copy: { slots: {} },
      image: { slots: {} },
    },
    html: null,
    image_adjust: {},
    job: null,
    undo: null,
    name: null,
    archived: false,
    ...patch,
  };
}

const cachedRun = (client: ReturnType<typeof renderWithQuery>["client"]) =>
  client.getQueryData<RunState>(getGetRunQueryKey("run-1"));

describe("StepPanel", () => {
  it("안을 고르면 서버에 선택을 보내고, 돌려받은 실행을 캐시에 넣는다", async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post("http://localhost/api/runs/run-1/steps/pod/select", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...makeRun(1), updated_at: "2026-01-01T00:00:05Z" });
      }),
    );
    const { client } = renderWithQuery(<StepPanel step="pod" run={makeRun(null)} locked={false} />);

    await user.click(screen.getByRole("button", { name: /2안.*기능 중심/ }));

    await waitFor(() => expect(cachedRun(client)?.steps.pod.slots.main.selected).toBe(1));
    expect(bodies).toEqual([{ slot: "main", index: 1, edited: null }]);
  });

  it("이미 고른 안을 다시 눌러도 서버에 보내지 않는다", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      http.post("http://localhost/api/runs/run-1/steps/pod/select", () => {
        requests += 1;
        return HttpResponse.json(makeRun(0));
      }),
    );
    const { client } = renderWithQuery(<StepPanel step="pod" run={makeRun(0)} locked={false} />);

    const chosen = screen.getByRole("button", { name: /1안.*안정감 중심/ });
    expect(chosen).toHaveAttribute("aria-pressed", "true");
    await user.click(chosen);

    expect(requests).toBe(0);
    expect(cachedRun(client)).toBeUndefined();
  });

  it("선택 요청이 실패하면 오류 메시지를 보여 주고 캐시는 바꾸지 않는다", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("http://localhost/api/runs/run-1/steps/pod/select", () =>
        HttpResponse.json({ detail: "이미 끝난 실행입니다." }, { status: 409 }),
      ),
    );
    const { client } = renderWithQuery(<StepPanel step="pod" run={makeRun(null)} locked={false} />);

    await user.click(screen.getByRole("button", { name: /3안.*감성 중심/ }));

    expect(await screen.findByText(/이미 끝난 실행입니다\./)).toBeInTheDocument();
    expect(cachedRun(client)).toBeUndefined();
  });

  it("작업이 도는 동안 생성 버튼을 막고 진행 표시를 보여 준다", () => {
    const job = { id: "j1", kind: "generate" as const, step: "pod" as const, slot: null, slots: null, started_at: "", error: null, basis: null };
    renderWithQuery(<StepPanel step="pod" run={makeRun(0, { job })} locked={false} />);

    expect(screen.getByRole("button", { name: /^생성 중$/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "생성 중지" })).toBeEnabled();
  });

  it("서버에 남은 작업 실패를 보여 주고 닫을 수 있다", async () => {
    const user = userEvent.setup();
    const job = { id: "j2", kind: "generate" as const, step: "pod" as const, slot: null, slots: null, started_at: "", error: "생성에 실패했습니다.", basis: null };
    renderWithQuery(<StepPanel step="pod" run={makeRun(0, { job })} locked={false} />);

    expect(screen.getByText("생성에 실패했습니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "오류 닫기" }));
    expect(screen.queryByText("생성에 실패했습니다.")).not.toBeInTheDocument();
  });
});
