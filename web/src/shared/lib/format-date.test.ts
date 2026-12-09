import { describe, expect, it } from "vitest";
import { formatDateTime } from "./format-date";

describe("formatDateTime", () => {
  it("uses the wall clock written by the server", () => {
    expect(formatDateTime("2026-12-09T19:37:40.535209")).toBe("12월 9일 19:37");
    expect(formatDateTime("2026-01-02T03:04:00Z")).toBe("1월 2일 03:04");
  });

  it("returns unknown text as is", () => {
    expect(formatDateTime("")).toBe("");
  });
});
