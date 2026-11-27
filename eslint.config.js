import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import regexp from 'eslint-plugin-regexp';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import noComments from './tools/eslint/no-comments.js';

const AGENT_SDK = {
  group: ['@anthropic-ai/claude-agent-sdk', '@anthropic-ai/claude-agent-sdk/*'],
  message: 'Only packages/agent-runtime talks to the Agent SDK (ADR-0001).',
};

const COMPONENT_LIBRARIES = {
  group: [
    'radix-ui',
    '@radix-ui/*',
    '@dnd-kit/*',
    'react-aria-components',
    '@xyflow/*',
    '@phosphor-icons/react',
    '@phosphor-icons/react/*',
  ],
  message:
    'Screens import components and icons from @crowd-control/ui, never the library underneath (ADR-0006).',
};

const OTHER_ICON_FAMILIES = {
  group: [
    'lucide-react',
    'react-icons',
    'react-icons/*',
    '@tabler/icons-react',
    '@heroicons/*',
    '@remixicon/*',
  ],
  message:
    'One icon family for the whole panel: Phosphor, through @crowd-control/ui (docs/desenho.md).',
};

const VSCODE_OUTSIDE_THE_ADAPTER = {
  name: 'vscode',
  message: 'Only apps/extension/src/vscode talks to the VS Code API; decisions stay testable.',
};

const typeChecked = {
  extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
  languageOptions: {
    parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/restrict-template-expressions': [
      'error',
      {
        allowNumber: true,
        allowAny: false,
        allowBoolean: false,
        allowNever: false,
        allowNullish: false,
        allowRegExp: false,
      },
    ],
    '@typescript-eslint/prefer-nullish-coalescing': [
      'error',
      { ignorePrimitives: { boolean: true, string: true } },
    ],
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
    ],
  },
};

const reactRules = {
  plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
  rules: {
    ...reactHooks.configs.recommended.rules,
    'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/dist',
      '**/coverage',
      '**/node_modules',
      '.local',
      '.turbo',
      'apps/desktop/release',
      'apps/desktop/stage',
      'playwright-report',
      'test-results',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    plugins: { regexp, 'crowd-control': { rules: { 'no-comments': noComments } } },
    rules: { ...regexp.configs.recommended.rules, 'crowd-control/no-comments': 'error' },
  },
  js.configs.recommended,
  {
    files: ['*.{js,mjs,cjs,ts}', 'tools/**/*.{js,mjs}', 'apps/*/*.{js,ts}', 'packages/*/*.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['packages/{protocol,core,connector-kit,connector-skills-bridge}/src/**/*.ts'],
    ...typeChecked,
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: ['packages/agent-runtime/src/**/*.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
  },
  {
    files: ['packages/agent-runtime-scripted/src/**/*.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: ['apps/daemon/{src,scripts}/**/*.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: ['apps/desktop/src/**/*.ts', 'apps/desktop/vite.config.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: ['apps/desktop/scripts/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['apps/desktop/scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  {
    files: ['apps/extension/src/**/*.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [VSCODE_OUTSIDE_THE_ADAPTER],
          patterns: [AGENT_SDK, COMPONENT_LIBRARIES],
        },
      ],
    },
  },
  {
    files: ['apps/extension/src/vscode/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.browser },
    plugins: reactRules.plugins,
    rules: {
      ...typeChecked.rules,
      ...reactRules.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, OTHER_ICON_FAMILIES] }],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.browser },
    plugins: reactRules.plugins,
    rules: {
      ...typeChecked.rules,
      ...reactRules.rules,
      'no-restricted-imports': [
        'error',
        { patterns: [AGENT_SDK, COMPONENT_LIBRARIES, OTHER_ICON_FAMILIES] },
      ],
    },
  },
  {
    files: ['e2e/**/*.ts', 'e2e-vscode/**/*.ts', 'playwright.config.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
  },
  {
    files: ['**/*.test.{ts,tsx}'],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/no-disabled-tests': 'error',
      'vitest/no-focused-tests': 'error',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
