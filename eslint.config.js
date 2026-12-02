import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import regexp from 'eslint-plugin-regexp';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tseslint from 'typescript-eslint';
import noComments from './tools/eslint/no-comments.js';

const AGENT_SDK = {
  group: ['@anthropic-ai/claude-agent-sdk', '@anthropic-ai/claude-agent-sdk/*'],
  message:
    'Only packages/account-probe and packages/assistant-brain talk to the Agent SDK (ADR-0029, ADR-0033).',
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
    'One icon family for the whole panel: Phosphor, through @crowd-control/ui (docs/design.md).',
};

const VSCODE_OUTSIDE_THE_ADAPTER = {
  name: 'vscode',
  message: 'Only apps/extension/src/vscode talks to the VS Code API; decisions stay testable.',
};

const SOURCES = [
  'apps/*/src/**/*.{ts,tsx}',
  'packages/*/src/**/*.{ts,tsx}',
  'packages/*/scripts/**/*.ts',
  'e2e/**/*.ts',
  'e2e-vscode/**/*.ts',
  'playwright.config.ts',
];

const TESTS = [
  '**/*.test.{ts,tsx}',
  '**/src/testing/**',
  '**/src/testing.ts',
  'packages/assistant-voice-pipeline/src/integration-rig.ts',
  'e2e/**',
  'e2e-vscode/**',
  'playwright.config.ts',
];

const RULES_THE_TYPE_CHECKER_DECIDES = {
  rules: [
    'sonarjs/null-dereference',
    'sonarjs/argument-type',
    'sonarjs/function-return-type',
    'sonarjs/different-types-comparison',
    'sonarjs/no-alphabetical-sort',
  ],
  reason:
    'JavaScript symbolic checks that ignore the TypeScript types. strictTypeChecked decides them, and require-array-sort-compare is the typed form of the sort rule. Every sample read on 2026-11-29 was a false positive.',
};

const HOTSPOTS_THAT_TESTS_NEED = {
  rules: [
    'sonarjs/publicly-writable-directories',
    'sonarjs/no-clear-text-protocols',
    'sonarjs/no-hardcoded-ip',
    'sonarjs/no-os-command-from-path',
  ],
  reason:
    'Tests build throwaway folders under the system temp folder, call the local service over http on the loopback address and run node and git from the PATH.',
};

const RULES_ANOTHER_RULE_OWNS = {
  rules: ['sonarjs/no-unused-vars'],
  reason:
    '@typescript-eslint/no-unused-vars owns unused names and keeps the underscore convention for a value left out on purpose; the copy ignores the convention.',
};

const RULES_AGAINST_MEANINGFUL_NAMES = {
  rules: ['sonarjs/redundant-type-aliases'],
  reason:
    'An alias such as SyncCursor = string is how this code says what a string means: the information lives in the name.',
};

const RULES_REACT_ALREADY_ENFORCES = {
  rules: ['sonarjs/prefer-read-only-props'],
  reason:
    'React never hands a component writable props, and react-hooks already refuses mutation during render; a Readonly wrapper on each props type adds noise and catches nothing more.',
};

const SCROLLING_BLOCKS_TAKE_FOCUS = {
  options: { tags: ['pre', 'section'], roles: ['tabpanel'], allowExpressionValues: true },
  reason:
    'A block that scrolls on its own takes focus so the keyboard can scroll it; the end-to-end accessibility scan (scrollable-region-focusable) requires it.',
};

function turnedOff(...groups) {
  return Object.fromEntries(groups.flatMap((group) => group.rules.map((rule) => [rule, 'off'])));
}

const SIZE_LIMITS = {
  complexity: ['error', 14],
  'max-depth': ['error', 3],
  'max-params': ['error', 2],
  'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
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
    '@typescript-eslint/require-array-sort-compare': ['error', { ignoreStringArrays: true }],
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
    files: [
      'packages/{protocol,core,connector-kit,connector-skills-bridge,assistant-runtime,assistant-gate}/src/**/*.ts',
    ],
    ...typeChecked,
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
  },
  {
    files: [
      'packages/{account-probe,assistant-brain,assistant-helper-client,assistant-voice-pipeline,harness-memory,quality}/src/**/*.ts',
      'packages/{assistant-brain,quality}/scripts/**/*.ts',
    ],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
  },
  {
    files: ['apps/daemon/src/**/*.ts'],
    ...typeChecked,
    languageOptions: { ...typeChecked.languageOptions, globals: globals.node },
    rules: {
      ...typeChecked.rules,
      'no-restricted-imports': ['error', { patterns: [AGENT_SDK, COMPONENT_LIBRARIES] }],
    },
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
    files: SOURCES,
    plugins: { sonarjs },
    rules: {
      ...sonarjs.configs.recommended.rules,
      ...turnedOff(
        RULES_THE_TYPE_CHECKER_DECIDES,
        RULES_ANOTHER_RULE_OWNS,
        RULES_AGAINST_MEANINGFUL_NAMES,
        RULES_REACT_ALREADY_ENFORCES,
      ),
    },
  },
  {
    files: TESTS,
    rules: turnedOff(HOTSPOTS_THAT_TESTS_NEED),
  },
  {
    files: SOURCES,
    ignores: TESTS,
    rules: SIZE_LIMITS,
  },
  {
    files: ['apps/web/src/**/*.tsx', 'packages/ui/src/**/*.tsx'],
    ignores: TESTS,
    ...jsxA11y.flatConfigs.recommended,
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      'jsx-a11y/no-noninteractive-tabindex': ['error', SCROLLING_BLOCKS_TAKE_FOCUS.options],
    },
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
