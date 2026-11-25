const ALLOWED_COMMENTS = [
  /^\s*eslint-(?:disable|enable)\b.*--\s*\S/,
  /^\s*@ts-expect-error\s+\S/,
  /^\/\s*<reference\s/,
  /^\s*MOCK:/,
  /^\s*TODO\([A-Z][A-Z0-9]*-\d+\)/,
];
const QUANTITY = /^[\d.,]+(?: ?[A-Za-zµ%]+)?$/;
const ARITHMETIC = /\d\s*[*+\-/]\s*\d/;

function isResultOfArithmetic(sourceCode, comment) {
  if (comment.type !== 'Line' || !QUANTITY.test(comment.value.trim())) return false;
  const codeBefore = sourceCode.lines[comment.loc.start.line - 1].slice(
    0,
    comment.loc.start.column,
  );
  return ARITHMETIC.test(codeBefore);
}

export default {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      comment:
        'No comments: put the meaning in a name, a test name, the review description or docs/.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          if (comment.type === 'Shebang') continue;
          if (ALLOWED_COMMENTS.some((pattern) => pattern.test(comment.value))) continue;
          if (isResultOfArithmetic(sourceCode, comment)) continue;
          context.report({ loc: comment.loc, messageId: 'comment' });
        }
      },
    };
  },
};
