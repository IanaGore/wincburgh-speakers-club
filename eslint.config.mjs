import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Build & generated outputs
    ".next/**",
    ".next.nosync/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".eslintcache",
    // Tooling, scratch, and non-app folders
    ".claude/**",
    ".claire/**",
    ".agents/**",
    ".Codex/**",
    ".worktrees/**",
    ".superpowers/**",
    "test-results/**",
    "playwright-report/**",
    "coverage/**",
    "supabase/**",
    "docs/**",
    "role-splits/**",
    "infra/**",
    "load-tests/**",
    // macOS iCloud conflict copies (e.g. "file 2.ts")
    "**/* [0-9].*",
    "**/* [0-9]/**",
  ]),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      // Dynamic Supabase Storage and external avatar URLs intentionally use <img>
      "@next/next/no-img-element": "off",
    },
  },
]);

export default eslintConfig;
