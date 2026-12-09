import { describe, expect, it } from "vitest";
import type { RunState } from "@/shared/api/generated/model";
import { EMPTY_DRAFT, diffPage, moveItem } from "./page-edit";

const option = <T,>(content: T) => ({ angle: "", warnings: [], content });
const slot = <T,>(options: T[], selected: number | null) => ({
  options,
  selected,
  edited: null,
  kept_edits: {},
  pending: 0,
  stale: [],
  failures: [],
});

const run = {
  id: "r",
  image_adjust: { "/a.png": { zoom: 2, x: 10, y: 10 } },
  steps: {
    pod: {
      slots: {
        main: slot(
          [option({ target_summary: "", rationale: "", items: [{ pod: "A", layout: "L1", reason: "" }, { pod: "B", layout: "L2", reason: "" }] })],
          0,
        ),
      },
    },
    copy: {
      slots: {
        main: slot(
          [option({ rationale: "", pods: [{ pod: "A", eyebrow: "A", headline: "h", headline_type: "a", body: "b", ending_order: "", factcheck: [] }] })],
          0,
        ),
      },
    },
    image: { slots: { A: slot([], 1) } },
  },
} as unknown as RunState;

describe("diffPage", () => {
  it("저장된 값과 같은 수정은 보내지 않는다", () => {
    const result = diffPage(run, {
      items: [
        { pod: "A", layout: "L1", reason: "" },
        { pod: "B", layout: "L2", reason: "" },
      ],
      texts: { A: { headline: "h", body: "b" } },
      images: { A: 1 },
      adjusts: { "/a.png": { zoom: 2, x: 10, y: 10 } },
    });
    expect(result.edit).toEqual({});
    expect(result.count).toBe(0);
  });

  it("바뀐 것만 모아 센다", () => {
    const result = diffPage(run, {
      ...EMPTY_DRAFT,
      items: moveItem(result0(), 0, 1),
      texts: { A: { headline: "새 헤드", body: "b" } },
      images: { A: 0 },
      adjusts: { "/b.png": { zoom: 1.5, x: 50, y: 50 } },
    });
    expect(result.edit.items?.map((i) => i.pod)).toEqual(["B", "A"]);
    expect(result.edit.copy).toEqual({ A: { headline: "새 헤드", body: "b" } });
    expect(result.edit.images).toEqual({ A: 0 });
    expect(result.count).toBe(4);
  });
});

function result0() {
  return diffPage(run, EMPTY_DRAFT).baseItems;
}
