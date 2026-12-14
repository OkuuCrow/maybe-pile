import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'release/**',
      'coverage/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'tests/unit/__snapshots__/**',
      // Rust build output (cargo writes generated JS assets under target/).
      'target/**',
      'src-tauri/target/**',
      'src-tauri/gen/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node }, ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    ...jsxA11y.flatConfigs.strict,
    plugins: { ...jsxA11y.flatConfigs.strict.plugins, 'react-hooks': reactHooks },
    languageOptions: { ...jsxA11y.flatConfigs.strict.languageOptions, globals: { ...globals.browser } },
    rules: {
      ...jsxA11y.flatConfigs.strict.rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // The renderer is sandboxed: it must never import Node or Electron modules.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'child_process', 'os', 'crypto'],
              message: 'Renderer code cannot use Node APIs; call the preload bridge instead.',
            },
            { group: ['electron'], message: 'Renderer code cannot import Electron.' },
            {
              group: ['@tauri-apps/*'],
              message: 'Only src/renderer/api/tauri-api.ts may talk to Tauri; use getApi() instead.',
            },
            {
              group: ['**/main/**', '**/db/**', '**/providers/**'],
              message: 'Renderer must not import main-process modules.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Never inject HTML; render text.',
        },
        { selector: "MemberExpression[property.name='innerHTML']", message: 'Never use innerHTML.' },
        // 2.3: shape and control sizing come from design tokens (styles/tokens.css), never inline styles.
        {
          selector:
            "JSXAttribute[name.name='style'] Property[key.name=/^(borderRadius|boxShadow|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|minHeight)$/]",
          message:
            'Use a CSS class with design tokens (styles/tokens.css) instead of inline radius/shadow/padding.',
        },
      ],
    },
  },
  {
    // The modules allowed to import @tauri-apps/api: the Tauri backend of the renderer Api, and
    // the webview compatibility probe (compat.html; built only with MP_COMPAT=1).
    files: ['src/renderer/api/tauri-api.ts', 'src/renderer/compat/compat.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*', 'electron'], message: 'Renderer code cannot use Node or Electron.' },
          ],
        },
      ],
    },
  },

  {
    files: ['src/shared/**/*.ts', 'src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'electron', '**/main/**', '**/db/**'],
              message: 'shared/ and domain/ must stay platform-neutral.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    // electron-builder reads a CommonJS config file.
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
