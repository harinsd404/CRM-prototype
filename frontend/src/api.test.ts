import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { api, isAbortError, onConnectionChange, setUnauthorizedHandler, withBase } from "./api";
import { server } from "./test/server";

describe("api 오류 처리", () => {
  it("서버가 한국어 detail을 주면 그대로 보여 준다", async () => {
    server.use(http.get("/api/runs/r1", () => HttpResponse.json({ detail: "실행을 찾을 수 없습니다." }, { status: 404 })));
    await expect(api.getRun("r1")).rejects.toThrow("실행을 찾을 수 없습니다.");
  });

  it("detail이 없으면 상태 코드를 담은 기본 문구를 쓴다", async () => {
    server.use(http.get("/api/runs/r1", () => new HttpResponse("not json", { status: 404 })));
    await expect(api.getRun("r1")).rejects.toThrow("요청을 처리하지 못했습니다. (404)");
  });

  it("422 검증 오류(detail 배열)는 msg를 이어 붙이고, 한글이 없으면 안내 문구를 앞에 붙인다", async () => {
    server.use(
      http.get("/api/runs/r1", () =>
        HttpResponse.json({ detail: [{ msg: "field required" }, { msg: "too short" }] }, { status: 422 }),
      ),
    );
    await expect(api.getRun("r1")).rejects.toThrow("입력 형식이 맞지 않습니다.\nfield required, too short");
  });

  it("5xx는 서버 오류 문구를, 502~504는 AI 서버 안내를 보여 준다", async () => {
    server.use(http.get("/api/runs/a", () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
    await expect(api.getRun("a")).rejects.toThrow(/서버에서 오류가 났습니다\..*\nboom/s);
    server.use(http.get("/api/runs/b", () => HttpResponse.json({}, { status: 503 })));
    await expect(api.getRun("b")).rejects.toThrow("AI 서버가 바쁘거나 응답이 늦습니다.");
  });

  it("401이면 로그인 풀림 안내와 함께 unauthorized 핸들러를 부른다 (/auth/ 경로는 제외)", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    try {
      server.use(
        http.get("/api/runs/r1", () => HttpResponse.json({ detail: "x" }, { status: 401 })),
        http.get("/api/auth/me", () => HttpResponse.json({ detail: "로그인이 필요합니다." }, { status: 401 })),
      );
      await expect(api.getRun("r1")).rejects.toThrow("로그인이 풀렸습니다. 다시 로그인해 주세요.");
      expect(handler).toHaveBeenCalledTimes(1);

      await expect(api.me()).rejects.toThrow("로그인이 필요합니다.");
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      setUnauthorizedHandler(() => {});
    }
  });

  it("네트워크 오류는 연결 안내 오류로 바꾸고 연결 상태 구독자에게 알린다", async () => {
    server.use(http.get("/api/runs/r1", () => HttpResponse.error()));
    const states: boolean[] = [];
    const off = onConnectionChange((connected) => states.push(connected));
    await expect(api.getRun("r1")).rejects.toThrow("서버에 연결할 수 없습니다.");
    expect(states).toEqual([false]);

    // 다시 응답이 오면 연결됨으로 돌아온다
    server.use(http.get("/api/runs/r1", () => HttpResponse.json({ id: "r1" })));
    await expect(api.getRun("r1")).resolves.toMatchObject({ id: "r1" });
    expect(states).toEqual([false, true]);
    off();
  });

  it("화면이 취소한 요청은 연결 끊김으로 보지 않고 AbortError 그대로 던진다", async () => {
    server.use(http.get("/api/runs/r1", () => HttpResponse.json({ id: "r1" })));
    const states: boolean[] = [];
    const off = onConnectionChange((connected) => states.push(connected));
    const controller = new AbortController();
    controller.abort();
    const error = await api.getRun("r1", controller.signal).catch((e: unknown) => e);
    off();
    expect(isAbortError(error)).toBe(true);
    expect((error as Error).message).not.toContain("서버에 연결할 수 없습니다");
    expect(states).toEqual([]);
  });
});

describe("withBase", () => {
  it("/api/로 시작하는 주소만 다루고 나머지는 그대로 둔다", () => {
    expect(withBase("/api/x.png")).toBe("/api/x.png"); // 테스트의 BASE_URL은 /
    expect(withBase("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(withBase(null)).toBeNull();
  });
});
