import next from "eslint-config-next";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...next,
  ...nextTs,
  { ignores: [".next/**", ".next-test/**", "node_modules/**", ".claude/**", "data/**", "drizzle/**", "public/**", "next-env.d.ts"] },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "react-hooks/set-state-in-effect": "off",
      "@next/next/no-img-element": "off",
    },
  },
  // Marketing pages are their own root layout; plain links are full page loads by design.
  { files: ["src/site/**", "src/app/(site)/**"], rules: { "@next/next/no-html-link-for-pages": "off" } },
];
export default config;
