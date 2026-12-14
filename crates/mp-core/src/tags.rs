//! Tag normalization. Port of `cleanTagName` (`src/domain/tag-manager.ts`) and `foldText` /
//! `tagKey` (`src/domain/normalize.ts`); vectors in `tests/golden/tags.json`.
//!
//! Display form: NFC, C0/C1 controls and U+2028/U+2029 → space, trimmed, whitespace collapsed,
//! at most 64 code points. Key: NFKD, marks removed, lowercased (case- and accent-insensitive).

use crate::js;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

pub const TAG_MAX_LENGTH: usize = 64;
pub const TAGS_PER_ITEM: usize = 100;

fn is_tag_control(c: char) -> bool {
    matches!(c, '\u{00}'..='\u{1F}' | '\u{7F}'..='\u{9F}' | '\u{2028}' | '\u{2029}')
}

/// `normalizeTagDisplay`: NFC, controls → space, trim, collapse whitespace.
pub fn normalize_tag_display(tag: &str) -> String {
    let nfc: String = tag.nfc().map(|c| if is_tag_control(c) { ' ' } else { c }).collect();
    js::collapse_ws(js::trim(&nfc))
}

/// `cleanTagName`: the display form capped at 64 code points (never splitting a character).
pub fn clean_tag_name(raw: &str) -> String {
    let s = normalize_tag_display(raw);
    if s.chars().count() > TAG_MAX_LENGTH {
        let cut: String = s.chars().take(TAG_MAX_LENGTH).collect();
        js::trim_end(&cut).to_string()
    } else {
        s
    }
}

/// `foldText`: removes diacritics and case ("Pokémon" → "pokemon").
pub fn fold_text(s: &str) -> String {
    let stripped: String = s.nfkd().filter(|c| !is_combining_mark(*c)).collect();
    stripped.to_lowercase()
}

/// Uniqueness key for a tag.
pub fn tag_key(tag: &str) -> String {
    fold_text(&normalize_tag_display(tag))
}

/// `checkTagName`: Ok((name, key)) or the user-facing message.
pub fn check_tag_name(raw: &str) -> Result<(String, String), &'static str> {
    let name = clean_tag_name(raw);
    if name.is_empty() {
        return Err("Enter a tag name.");
    }
    let key = tag_key(&name);
    if key.is_empty() {
        return Err("Enter a tag name.");
    }
    Ok((name, key))
}

/// `uniqueTags`: de-duplicates by key, keeping the first spelling.
pub fn unique_tags<'a>(tags: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for raw in tags {
        let display = normalize_tag_display(raw);
        let key = tag_key(&display);
        if key.is_empty() || !seen.insert(key) {
            continue;
        }
        out.push(display);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn does_not_split_a_character_at_the_cap() {
        let s = format!("{}😀😀", "a".repeat(63));
        let c = clean_tag_name(&s);
        assert_eq!(c.chars().count(), 64);
        assert!(c.ends_with('😀'));
    }

    #[test]
    fn unique_keeps_first_spelling() {
        assert_eq!(unique_tags(["Sci-fi", "SCI-FI", " rpg", "RPG", ""]), vec!["Sci-fi", "rpg"]);
    }
}
