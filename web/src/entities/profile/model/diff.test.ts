import { describe, expect, it } from "vitest";
import { diffProfiles, flattenProfile } from "./diff";
import type { ProductProfile } from "@/shared/api/generated/model";

const profile = (overrides: Partial<ProductProfile> = {}): ProductProfile => ({
  device_noun: "폴더블폰",
  device_rules: "device",
  screen_rules: "screen",
  usage: "usage",
  person_rules: "person",
  check: "check",
  edit_rules: "edit",
  photo_slots: [{ key: "front", label: "앞면", caption: "front view", required: true }],
  states: [
    {
      key: "open",
      label: "펼침",
      brief_hint: "hint",
      rules: "rules",
      shows_screen: true,
      orientation: "portrait",
      photos: ["front", "back"],
    },
  ],
  reference_color: "black",
  color_slot: null,
  copy_terms: "terms",
  pod_guide: "pod",
  copy_guide: "copy",
  visual_guide: "visual",
  ...overrides,
});

describe("flattenProfile", () => {
  it("사진 자리와 상태를 '그룹.키.항목' 형태로 펼친다", () => {
    const flat = flattenProfile(profile());
    expect(flat["photo_slots.front.label"]).toBe("앞면");
    expect(flat["photo_slots.front.required"]).toBe("true");
    expect(flat["states.open.shows_screen"]).toBe("true");
    expect(flat["states.open.photos"]).toBe("front, back");
  });

  it("비어 있는 선택 항목은 빈 문자열로 둔다", () => {
    const flat = flattenProfile(profile({ color_slot: null }));
    expect(flat.color_slot).toBe("");
  });
});

describe("diffProfiles", () => {
  it("같은 프로필이면 바뀐 곳이 없다", () => {
    expect(diffProfiles(profile(), profile())).toEqual([]);
  });

  it("글이 바뀐 항목만 전/후 값과 함께 돌려준다", () => {
    const changes = diffProfiles(profile(), profile({ device_rules: "new device", copy_guide: "new copy" }));
    expect(changes).toEqual([
      { field: "device_rules", before: "device", after: "new device" },
      { field: "copy_guide", before: "copy", after: "new copy" },
    ]);
  });

  it("새로 생긴 사진 자리는 before=null, 지워진 자리는 after=null이다", () => {
    const added = { key: "side", label: "옆면", caption: "side", required: false };
    const base = profile();
    const withExtra = profile({ photo_slots: [...base.photo_slots, added] });

    const appeared = diffProfiles(base, withExtra);
    expect(appeared.map((c) => c.field)).toEqual([
      "photo_slots.side.label",
      "photo_slots.side.caption",
      "photo_slots.side.required",
    ]);
    expect(appeared.every((c) => c.before === null && c.after !== null)).toBe(true);

    const removed = diffProfiles(withExtra, base);
    expect(removed.every((c) => c.before !== null && c.after === null)).toBe(true);
  });

  it("상태의 사진 목록이 바뀌면 쉼표로 이은 글로 비교한다", () => {
    const base = profile();
    const changed = profile({ states: [{ ...base.states[0], photos: ["front"] }] });
    expect(diffProfiles(base, changed)).toEqual([
      { field: "states.open.photos", before: "front, back", after: "front" },
    ]);
  });
});
