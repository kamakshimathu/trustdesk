import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/next-env.d.ts',
      '**/src/generated/**',
      '.reference/**',
      '**/.env',
      '**/.env.*',
      '**/*.env',
      '**/*.env.*',
    ],
  },
  ...tseslint.configs.recommended,
);
