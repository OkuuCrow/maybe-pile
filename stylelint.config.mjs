/** Stylelint: token enforcement for the 2.3 flat look (see scripts/stylelint-mp-tokens.mjs). */
export default {
  plugins: ['./scripts/stylelint-mp-tokens.mjs'],
  // tokens.css is the one place allowed to define px radii, heights and elevations.
  ignoreFiles: ['src/renderer/styles/tokens.css', 'dist/**', 'release/**', 'node_modules/**'],
  rules: {
    'maybe-pile/use-tokens': true,
    'color-no-invalid-hex': true,
    'declaration-block-no-duplicate-properties': [
      true,
      { ignore: ['consecutive-duplicates-with-different-values'] },
    ],
    'block-no-empty': true,
  },
};
