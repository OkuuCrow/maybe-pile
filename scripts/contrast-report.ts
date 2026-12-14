/**
 * Prints measured WCAG contrast ratios for the built-in themes × accents as Markdown
 * (docs/design-language.md). Usage: node scripts/run-ts.mjs scripts/contrast-report.ts
 */
import { ACCENTS, withAccent } from '../src/domain/look';
import { contrastRatio } from '../src/domain/contrast';
import { ACCENTABLE_THEME_IDS, BUILTIN_THEMES, CONTRAST_PAIRS, colorOf } from '../src/domain/themes';

const KEY = [
  'Text on background',
  'Muted text on background',
  'Text on surface',
  'Button text on accent',
  'Accent (links) on surface',
  'Text on accent tint (active nav)',
  'Focus ring on background',
  'Control borders on surface',
  'Text on marigold highlight',
];

for (const t of BUILTIN_THEMES) {
  const accents = ACCENTABLE_THEME_IDS.has(t.id) ? ACCENTS : (['(own)'] as const);
  console.log(`\n#### ${t.name}\n`);
  console.log(`| Pair (min) | ${accents.join(' | ')} |`);
  console.log(`|---|${accents.map(() => '---:').join('|')}|`);
  for (const label of KEY) {
    const p = CONTRAST_PAIRS.find((x) => x.label === label);
    if (!p) continue;
    const cells = accents.map((a) => {
      const tok = a === '(own)' ? t.tokens : withAccent(t.tokens, a);
      return (contrastRatio(colorOf(tok, p.fg), colorOf(tok, p.bg), tok.colors.bg) ?? 0).toFixed(2);
    });
    console.log(`| ${label} (${p.min}) | ${cells.join(' | ')} |`);
  }
  let worst = { label: '', ratio: 99, min: 0 };
  for (const a of accents) {
    const tok = a === '(own)' ? t.tokens : withAccent(t.tokens, a);
    for (const p of CONTRAST_PAIRS) {
      const r = contrastRatio(colorOf(tok, p.fg), colorOf(tok, p.bg), tok.colors.bg) ?? 0;
      if (r / p.min < worst.ratio / (worst.min || 1))
        worst = { label: `${p.label} (${a})`, ratio: r, min: p.min };
    }
  }
  console.log(`\nClosest to its floor: ${worst.label} — ${worst.ratio.toFixed(2)}:1 (needs ${worst.min}:1).`);
}
