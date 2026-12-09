import { describe, expect, it } from "vitest";
import { normalizeHex, parseColors, serializeColors } from "./colors";

describe("colors", () => {
  it("이름 뒤 헥스를 읽고 3자리 헥스를 6자리로 늘린다", () => {
    expect(parseColors("라벤더 #c8b6e2, 그라파이트, 실버 (#abc)")).toEqual([
      { name: "라벤더", hex: "#C8B6E2" },
      { name: "그라파이트", hex: "" },
      { name: "실버", hex: "#AABBCC" },
    ]);
  });

  it("형식이 맞지 않는 헥스는 버리고 이름만 남긴다", () => {
    expect(serializeColors([{ name: " 블루 ", hex: "#12" }, { name: "", hex: "#FFFFFF" }, { name: "레드", hex: "#FF0000" }])).toBe(
      "블루, 레드 #FF0000",
    );
  });

  it("빈 헥스는 빈 문자열", () => {
    expect(normalizeHex("  ")).toBe("");
  });
});
