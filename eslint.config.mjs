import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

// Lint was broken (no eslint dep/config, `pnpm lint` could not run at all).
// Baseline: Next core-web-vitals + TypeScript rules. Pre-existing debt is
// surfaced as warnings, not hidden: explicit-any and the React Compiler
// hooks rules (set-state-in-effect/purity/immutability/refs) flag dozens of
// established data-fetching effects; fixing those is a refactor, not a
// verification fix. New code should not add warnings.
const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    ignores: ['.next/**', 'node_modules/**', 'worker/**/node_modules/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
    },
  },
  {
    // Baileys worker is plain Node, not React: useMultiFileAuthState is
    // not a React hook.
    files: ['worker/**/*.mjs'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
]

export default eslintConfig
