import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./server";

// 앱은 상대 주소(/api/...)로 fetch한다. Node의 fetch는 기준 주소가 없으면 거부하므로 jsdom 주소를 붙여 준다
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, init) =>
  nativeFetch(typeof input === "string" && input.startsWith("/") ? new URL(input, window.location.href) : input, init);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
