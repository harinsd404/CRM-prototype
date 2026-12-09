import { describe, expect, it } from "vitest";
import { adjustFromRect, imageRect } from "./crop";

const frame = { left: 100, top: 50, width: 400, height: 200 };

describe("crop math", () => {
  it("확대하지 않으면 사진이 칸과 같고 초점은 가운데로 둔다", () => {
    expect(imageRect(frame, { zoom: 1, x: 30, y: 70 })).toEqual(frame);
    expect(adjustFromRect(frame, 1, 0, 0)).toEqual({ zoom: 1, x: 50, y: 50 });
  });

  it("사진 위치와 저장 형식이 서로 되돌아간다", () => {
    const adjust = { zoom: 2, x: 25, y: 80 };
    const rect = imageRect(frame, adjust);
    expect(adjustFromRect(frame, adjust.zoom, rect.left, rect.top)).toEqual(adjust);
  });

  it("칸 밖으로 끌면 빈 곳이 생기지 않게 끝에 맞춘다", () => {
    expect(adjustFromRect(frame, 2, 1000, -1000)).toEqual({ zoom: 2, x: 0, y: 100 });
  });
});
