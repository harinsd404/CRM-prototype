import { setupServer } from "msw/node";

/** 테스트마다 server.use(...)로 필요한 /api 응답만 등록한다. 등록하지 않은 요청은 오류로 처리한다 */
export const server = setupServer();
