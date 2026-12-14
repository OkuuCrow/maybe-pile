// Stylelint plugin "maybe-pile/use-tokens" (2.3): keeps the flat, token-driven look from
// regressing. Outside src/renderer/styles/tokens.css (ignored in stylelint.config.mjs):
//  1. border-radius (and longhands) may only use var(--radius-*) tokens or 0;
//  2. box-shadow may only be none, an inset/focus ring, or var(--elevation-overlay);
//  3. on controls (buttons, inputs, tabs, chips, badges, menus …) height/min-height/padding
//     may not use raw px literals (use --control-h*, --control-px, --space-*).
//  4. (2.5) no raw colors (hex, rgb(), hsl(), named colors) — use var(--mp-*) / var(--list-*);
//     system colors (Canvas, CanvasText, Highlight …) for forced-colors are allowed;
//  5. (2.5) transition/animation durations and delays must use var(--dur-*) / var(--stagger)
//     (0 is fine), and easings must use var(--ease-*) (or `linear` for the spinner);
//  6. box-shadow may also use the depth tokens var(--elevation-card|lift|stack).
// Justified exceptions: `/* stylelint-disable-next-line maybe-pile/use-tokens -- why */`.
import stylelint from 'stylelint';

const {
  createPlugin,
  utils: { report, ruleMessages },
} = stylelint;

export const ruleName = 'maybe-pile/use-tokens';
export const messages = ruleMessages(ruleName, {
  radius: (v) => `Use a --radius-* token for border-radius (found "${v}"). See docs/customization.md.`,
  shadow: (v) =>
    `Only var(--elevation-overlay) (overlays) or inset rings are allowed for box-shadow (found "${v}").`,
  font: (v) => `Text must never be smaller than 12px: use max(12px, ${v}) (found "${v}").`,
  control: (p, v) =>
    `Controls must size with tokens, not px literals: ${p}: ${v} (use --control-h*, --control-px, --space-*).`,
  color: (p, v) =>
    `Use a color token (var(--mp-*)) instead of a raw color: ${p}: ${v}. See docs/design-language.md.`,
  duration: (p, v) => `Use a duration token (var(--dur-*)) instead of a raw time: ${p}: ${v}.`,
  easing: (p, v) => `Use an easing token (var(--ease-*)) instead of a raw easing: ${p}: ${v}.`,
});

const RAW_COLOR_RE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const NAMED_COLOR_RE =
  /(^|[\s,(])(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|maroon|navy|teal|olive|lime|aqua|fuchsia)(?=$|[\s,)])/i;
const TIME_RE = /(^|[\s(,])(?!0m?s\b)\d*\.?\d+m?s\b/;
const EASING_RE = /cubic-bezier\(|steps\(|(^|[\s,])(ease|ease-in|ease-out|ease-in-out)(?=$|[\s,])/;
const MOTION_PROPS =
  /^(transition|transition-duration|transition-delay|transition-timing-function|animation|animation-duration|animation-delay|animation-timing-function)$/;

const CONTROL_RE =
  /\.(button|button-small|button-tiny|icon-button|input|tab|chip|chip-remove|chip-toggle|chip-choice|badge|status-badge|radio-pill|nav-link|switch|menu-item|omnibox-option|palette-option|link-button|button-link|star-toggle|fav-toggle)(?![\w-])/;
const PX_RE = /(^|[\s(,])-?\d*\.?\d+px\b/;

function radiusOk(value) {
  return value
    .split(/\s+|\//)
    .filter(Boolean)
    .every(
      (part) => part === '0' || part === 'inherit' || /^var\(--radius-(xs|sm|md|lg|round)\)$/.test(part),
    );
}

const ruleFunction = (primary) => (root, result) => {
  if (!primary) return;
  root.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const value = decl.value.trim();
    if (/^border(-(top|bottom)-(left|right))?-radius$/.test(prop) && !radiusOk(value)) {
      report({ ruleName, result, node: decl, message: messages.radius(value) });
      return;
    }
    if (!prop.startsWith('--') && (RAW_COLOR_RE.test(value) || NAMED_COLOR_RE.test(value))) {
      report({ ruleName, result, node: decl, message: messages.color(prop, value) });
      return;
    }
    if (MOTION_PROPS.test(prop)) {
      if (TIME_RE.test(value)) {
        report({ ruleName, result, node: decl, message: messages.duration(prop, value) });
        return;
      }
      if (EASING_RE.test(value)) {
        report({ ruleName, result, node: decl, message: messages.easing(prop, value) });
        return;
      }
    }
    if (
      prop === 'box-shadow' &&
      !(
        value === 'none' ||
        /^inset\b/.test(value) ||
        /^var\(--elevation-(overlay|card|lift|stack)\)(,\s*var\(--elevation-(overlay|card|lift|stack)\))*$/.test(
          value,
        )
      )
    ) {
      report({ ruleName, result, node: decl, message: messages.shadow(value) });
      return;
    }
    if (prop === 'font-size') {
      const px = /^(\d*\.?\d+)px$/.exec(value);
      const rem = /^(\d*\.?\d+)(rem|em)$/.exec(value);
      if ((px && Number(px[1]) < 12) || (rem && Number(rem[1]) < 1)) {
        report({ ruleName, result, node: decl, message: messages.font(value) });
        return;
      }
    }
    const rule = decl.parent;
    const selector = rule && rule.type === 'rule' ? rule.selector : '';
    if (
      CONTROL_RE.test(selector) &&
      /^(height|min-height|padding|padding-(top|bottom|left|right|block|inline))$/.test(prop) &&
      PX_RE.test(value)
    )
      report({ ruleName, result, node: decl, message: messages.control(prop, value) });
  });
};
ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;
ruleFunction.meta = { url: 'https://github.com/OkuuCrow/maybe-pile/blob/main/docs/customization.md' };

export default createPlugin(ruleName, ruleFunction);
