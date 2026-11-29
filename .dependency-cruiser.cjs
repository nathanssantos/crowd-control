const TESTS = '\\.test\\.tsx?$';

module.exports = {
  extends: 'dependency-cruiser/configs/recommended',
  forbidden: [
    {
      name: 'no-orphans',
      comment:
        'A module nothing imports is dead code. Configuration files are read by their tools, not imported.',
      severity: 'error',
      from: {
        orphan: true,
        pathNot: [
          '(^|/)\\.[^/]+\\.(js|cjs|mjs|ts|json)$',
          '\\.d\\.(c|m)?ts$',
          '(^|/)tsconfig\\.json$',
          '(^|/)[^/]+\\.config\\.(js|cjs|mjs|ts)$',
        ],
      },
      to: {},
    },
    {
      name: 'no-duplicate-dep-types',
      comment:
        'A package listed twice in package.json drifts. A peer dependency that is also a development dependency is how a library tests against the version it asks for.',
      severity: 'error',
      from: {},
      to: { moreThanOneDependencyType: true, dependencyTypesNot: ['type-only', 'npm-peer'] },
    },
    {
      name: 'not-to-deprecated',
      comment: 'A deprecated package gets no fixes.',
      severity: 'error',
      from: {},
      to: { dependencyTypes: ['deprecated'] },
    },
    {
      name: 'not-to-unresolvable',
      comment:
        'An import that resolves to nothing fails at run time. The vscode module is the one exception: VS Code provides it to the extension, and only its types are installed.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: '^vscode$' },
    },
    {
      name: 'no-circular',
      comment: 'A cycle between files hides which one owns the rule.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'agent-sdk-only-in-account-probe-and-assistant-brain',
      comment:
        'Only packages/account-probe and packages/assistant-brain talk to the Agent SDK (ADR-0029, ADR-0033).',
      severity: 'error',
      from: { pathNot: '^packages/(account-probe|assistant-brain)/' },
      to: { path: 'node_modules/@anthropic-ai/claude-agent-sdk' },
    },
    {
      name: 'protocol-depends-only-on-zod',
      comment:
        'The contract is shared by the panel and the service: it carries no runtime of either.',
      severity: 'error',
      from: { path: '^packages/protocol/src', pathNot: TESTS },
      to: { pathNot: ['^packages/protocol/src', 'node_modules/zod'] },
    },
    {
      name: 'core-stays-pure',
      comment:
        'The domain and its projections depend on the contract and nothing else (docs/architecture.md).',
      severity: 'error',
      from: { path: '^packages/core/src', pathNot: TESTS },
      to: { pathNot: ['^packages/core/src', '^packages/protocol/src'] },
    },
    {
      name: 'assistant-runtime-depends-only-on-the-contract',
      comment:
        'The conversation of the assistant is pure: the voice and the brain arrive through its ports.',
      severity: 'error',
      from: { path: '^packages/assistant-runtime/src', pathNot: TESTS },
      to: { pathNot: ['^packages/assistant-runtime/src', '^packages/protocol/src'] },
    },
    {
      name: 'assistant-gate-stays-pure',
      comment:
        'The authorization rules depend on the contract and zod only: no I/O, no Agent SDK (ADR-0034).',
      severity: 'error',
      from: { path: '^packages/assistant-gate/src', pathNot: TESTS },
      to: {
        pathNot: ['^packages/assistant-gate/src', '^packages/protocol/src', 'node_modules/zod'],
      },
    },
    {
      name: 'connector-kit-depends-only-on-the-contract',
      comment:
        'The connector contract carries no runtime: a connector gets what it needs injected.',
      severity: 'error',
      from: { path: '^packages/connector-kit/src', pathNot: TESTS },
      to: {
        pathNot: ['^packages/connector-kit/src', '^packages/protocol/src', 'node_modules/zod'],
      },
    },
    {
      name: 'connectors-depend-only-on-the-kit',
      comment: 'A connector speaks the kit and the contract, never the service or the panel.',
      severity: 'error',
      from: { path: '^packages/connector-(?!kit/)[^/]+/src', pathNot: TESTS },
      to: {
        pathNot: ['^packages/connector-[^/]+/src', '^packages/protocol/src', 'node_modules/zod'],
      },
    },
    {
      name: 'assistant-helper-client-depends-only-on-zod-and-node',
      comment:
        'The client of the native helper speaks the helper protocol only: zod and Node, nothing of the service (ADR-0036).',
      severity: 'error',
      from: { path: '^packages/assistant-helper-client/src', pathNot: TESTS },
      to: {
        pathNot: ['^packages/assistant-helper-client/src', 'node_modules/zod'],
        dependencyTypesNot: ['core'],
      },
    },
    {
      name: 'assistant-voice-pipeline-depends-only-on-its-ports',
      comment:
        'The voice pipeline joins the helper client and the runtime port: zod and Node, never the service or the Agent SDK.',
      severity: 'error',
      from: { path: '^packages/assistant-voice-pipeline/src', pathNot: TESTS },
      to: {
        pathNot: [
          '^packages/assistant-voice-pipeline/src',
          '^packages/assistant-helper-client/src',
          '^packages/assistant-runtime/src',
          '^packages/protocol/src',
          'node_modules/zod',
        ],
        dependencyTypesNot: ['core'],
      },
    },
    {
      name: 'packages-never-depend-on-apps',
      comment: 'Apps assemble packages, never the other way around.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'apps-never-depend-on-each-other',
      comment: 'The panel and the service only meet through the contract.',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },
    {
      name: 'screens-never-reach-the-agent-sdk-packages',
      comment: 'The screens talk to the service over the contract, never to the Agent SDK.',
      severity: 'error',
      from: { path: '^(apps/web|packages/ui)/' },
      to: { path: '^packages/(account-probe|assistant-brain)/' },
    },
    {
      name: 'component-libraries-only-in-ui',
      comment:
        'Screens import components from @crowd-control/ui, never the library underneath (ADR-0006).',
      severity: 'error',
      from: { pathNot: '^packages/ui/' },
      to: {
        path: 'node_modules/(radix-ui|@radix-ui|@dnd-kit|react-aria-components|@xyflow|@phosphor-icons)/',
      },
    },
    {
      name: 'one-icon-family',
      comment: 'Every icon comes from Phosphor, through @crowd-control/ui (docs/design.md).',
      severity: 'error',
      from: {},
      to: {
        path: 'node_modules/(lucide-react|react-icons|@tabler/icons-react|@heroicons|@remixicon)/',
      },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|coverage|release|stage|\\.local|\\.turbo)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
  },
};
