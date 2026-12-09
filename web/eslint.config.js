import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import queryPlugin from "@tanstack/eslint-plugin-query";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const layers = ["app", "pages", "widgets", "features", "entities", "shared"];
const below = (layer) => layers.slice(layers.indexOf(layer) + 1);

const layerRules = layers.slice(1).map((layer) => ({
  files: [`src/${layer}/**/*.{ts,tsx}`],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: layers.filter((l) => !below(layer).includes(l) && l !== layer).map((l) => `@/${l}/*`).concat(layers.filter((l) => !below(layer).includes(l) && l !== layer).map((l) => `@/${l}`)),
            message: `${layer} 레이어는 아래 레이어(${below(layer).join(", ") || "없음"})만 가져올 수 있습니다.`,
          },
        ],
      },
    ],
  },
}));

export default tseslint.config(
  { ignores: [".next", "node_modules", "coverage", "src/shared/api/generated", "next-env.d.ts", ".pnpmfile.cjs"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  reactHooks.configs.flat.recommended,
  ...queryPlugin.configs["flat/recommended"],
  {
    plugins: { "@next/next": nextPlugin },
    rules: { ...nextPlugin.configs.recommended.rules, ...nextPlugin.configs["core-web-vitals"].rules },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, varsIgnorePattern: "^_" }],
      "@next/next/no-img-element": "off",
      "jsx-a11y/no-autofocus": "off",
    },
  },
  {
    files: ["src/shared/api/client.ts"],
    rules: { "@next/next/no-location-assign-relative-destination": "off" },
  },
  ...layerRules,
);
