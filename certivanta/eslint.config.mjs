import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
export default [...next, ...ts, { ignores: [".next/**", "next-env.d.ts", "public/sw.js", "scripts/brand-assets.js"] }, { rules: { "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }], "import/no-anonymous-default-export": "off", "@next/next/no-html-link-for-pages": "off" } }];
