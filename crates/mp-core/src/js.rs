//! Small helpers that reproduce the JavaScript semantics the TypeScript implementation
//! relies on, so results are identical (checked by the golden and differential tests).
//!
//! Rust's `char::is_whitespace` and `str::trim` follow Unicode `White_Space`, which differs
//! from ECMAScript `\s` / `String.prototype.trim`: JS includes U+FEFF and excludes U+0085.

/// ECMAScript `WhiteSpace` ∪ `LineTerminator` (what `\s` and `trim()` match).
pub fn is_js_ws(c: char) -> bool {
    matches!(
        c,
        '\u{09}'..='\u{0D}'
            | ' '
            | '\u{A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

/// The same set as a regex character class body, for use inside `regex` patterns.
pub const JS_WS_CLASS: &str =
    r"\t\n\x0B\x0C\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";

/// `String.prototype.trim`.
pub fn trim(s: &str) -> &str {
    s.trim_matches(is_js_ws)
}

/// `String.prototype.trimEnd`.
pub fn trim_end(s: &str) -> &str {
    s.trim_end_matches(is_js_ws)
}

/// `s.replace(/\s+/g, ' ')`.
pub fn collapse_ws(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_ws = false;
    for c in s.chars() {
        if is_js_ws(c) {
            if !in_ws {
                out.push(' ');
            }
            in_ws = true;
        } else {
            out.push(c);
            in_ws = false;
        }
    }
    out
}

/// `s.length` (UTF-16 code units).
pub fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// `Math.round`: nearest integer, ties toward +∞.
pub fn math_round(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let f = x.floor();
    // `x - floor(x)` is exact for doubles, so the tie test is exact too.
    if x - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}

/// `Number.prototype.toString()` for the values this crate formats (finite, |x| < 1e21).
pub fn number_to_string(x: f64) -> String {
    if x == x.trunc() && x.abs() < 1e21 {
        // Integers print without a fraction ("3", "-0" prints as "0").
        let i = x as i128;
        return i.to_string();
    }
    // Shortest round-trip representation, which is what both languages produce.
    let s = format!("{x}");
    s
}

/// `Number.prototype.toFixed(digits)` for finite |x| < 1e21: round half away from zero on the
/// exact decimal value of the double (Rust's `{:.n}` rounds ties to even instead).
pub fn to_fixed(x: f64, digits: usize) -> String {
    let neg = x < 0.0;
    let mag = x.abs();
    // 1100 fractional digits print any double exactly.
    let exact = format!("{mag:.1100}");
    let (int_part, frac_part) = exact.split_once('.').unwrap_or((&exact, ""));
    let mut digits_vec: Vec<u8> = int_part.bytes().chain(frac_part.bytes().take(digits)).map(|b| b - b'0').collect();
    let next = frac_part.as_bytes().get(digits).map(|b| b - b'0').unwrap_or(0);
    if next >= 5 {
        // Half or more of the next unit (ties included) rounds the magnitude up.
        let mut i = digits_vec.len();
        loop {
            if i == 0 {
                digits_vec.insert(0, 1);
                break;
            }
            i -= 1;
            if digits_vec[i] == 9 {
                digits_vec[i] = 0;
            } else {
                digits_vec[i] += 1;
                break;
            }
        }
    }
    let int_len = digits_vec.len() - digits;
    let mut out = String::new();
    let all_zero = digits_vec.iter().all(|d| *d == 0);
    if neg && !all_zero {
        out.push('-');
    }
    for d in &digits_vec[..int_len] {
        out.push((b'0' + d) as char);
    }
    if digits > 0 {
        out.push('.');
        for d in &digits_vec[int_len..] {
            out.push((b'0' + d) as char);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_whitespace_differs_from_unicode_white_space() {
        assert!(is_js_ws('\u{FEFF}'));
        assert!(!is_js_ws('\u{85}'));
        assert_eq!(trim("\u{FEFF} a \u{3000}"), "a");
        assert_eq!(trim("\u{85}a"), "\u{85}a");
    }

    #[test]
    fn math_round_ties_up() {
        assert_eq!(math_round(2.5), 3.0);
        assert_eq!(math_round(-2.5), -2.0);
        assert_eq!(math_round(0.499_999_999_999_999_94), 0.0);
    }

    #[test]
    fn to_fixed_matches_js() {
        assert_eq!(to_fixed(0.25, 1), "0.3");
        assert_eq!(to_fixed(1.25, 1), "1.3");
        assert_eq!(to_fixed(1.05, 1), "1.1"); // 1.05 is 1.0500000000000000444…
        assert_eq!(to_fixed(0.15, 1), "0.1"); // 0.1499999999999999944…
        assert_eq!(to_fixed(9.96, 1), "10.0");
        assert_eq!(to_fixed(4.0, 0), "4");
        assert_eq!(to_fixed(4.25, 1), "4.3");
    }

    #[test]
    fn number_to_string_integers() {
        assert_eq!(number_to_string(3.0), "3");
        assert_eq!(number_to_string(1.5), "1.5");
    }
}
