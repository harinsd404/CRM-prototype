import { describe, expect, it } from "vitest";
import { fieldsFrom, podsValid, type PodRow } from "./form";

const row = (name: string, enabled = true): PodRow => ({ name, key: "", spec: "", visual: "", enabled });

describe("podsValid", () => {
  it("체크한 Pod가 하나 이상이고 이름이 모두 있고 겹치지 않아야 한다", () => {
    expect(podsValid([row("디자인"), row("카메라")])).toBe(true);
    expect(podsValid([row("디자인", false)])).toBe(false);
    expect(podsValid([row("디자인"), row(" ")])).toBe(false);
    expect(podsValid([row("디자인"), row("디자인 ")])).toBe(false);
    expect(podsValid([row("디자인"), row("", false)])).toBe(true);
  });
});

describe("fieldsFrom", () => {
  it("빠진 선택 값은 기본값으로 채운다", () => {
    const fields = fieldsFrom({ persona: "p", mood: "WARM", product_name: "x", colors: "c", pods: [{ name: "a" }] });
    expect(fields).toMatchObject({ target_id: "P1", template_id: null, product_images: {}, extra_product_images: [], profile: null });
  });
});
