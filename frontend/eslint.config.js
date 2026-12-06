import js from "@eslint/js";
import globals from "globals";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// TypeScript 7(네이티브)은 typescript-eslint가 쓰는 타입 정보 API를 아직 주지 않는다.
// 그래서 타입 정보가 필요 없는 규칙(recommended)만 쓰고, 타입 검사는 `pnpm typecheck`(tsc)가 맡는다.
export default tseslint.config(
  { ignores: ["dist", "node_modules", "coverage"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["*.config.{js,ts}", ".pnpmfile.cjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // 구조 분해로 키를 빼는 관용구({ [k]: _drop, ...rest })는 쓰지 않은 변수로 보지 않는다
    rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, varsIgnorePattern: "^_" }] },
  },
  {
    // 기존 코드에 많아 한 번에 고치면 앱 동작이 바뀔 수 있는 규칙은 warn으로 두고 나눠서 고친다 (#44 PR 설명 참고)
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // React Compiler 대비 규칙: 렌더 중 ref 갱신, effect 안 setState 등 기존 패턴이 걸린다
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      // 모달 배경 클릭 닫기, 카드 div 클릭 등 마크업을 바꿔야 하는 접근성 규칙
      "jsx-a11y/click-events-have-key-events": "warn",
      "jsx-a11y/no-static-element-interactions": "warn",
      "jsx-a11y/no-noninteractive-element-interactions": "warn",
      "jsx-a11y/no-autofocus": "warn",
      "jsx-a11y/label-has-associated-control": "warn",
    },
  },
);
