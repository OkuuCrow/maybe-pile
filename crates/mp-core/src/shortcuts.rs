//! Keyboard shortcut chords. Port of the parsing, event mapping, binding resolution and
//! conflict rules in `src/domain/shortcuts.ts`; vectors in `tests/golden/shortcuts.json`.
//!
//! The command table is generated from the TypeScript source (`npm run rust:data` →
//! `data/commands.json`); `tests/unit/rust-data.test.ts` fails when it is stale.

use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    App,
    Library,
    Item,
    Dialog,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CommandDef {
    pub id: String,
    pub scope: Scope,
    pub defaults: Vec<String>,
    pub fewer: Vec<String>,
    #[serde(default)]
    pub fixed: bool,
}

pub fn commands() -> &'static [CommandDef] {
    static CMDS: OnceLock<Vec<CommandDef>> = OnceLock::new();
    CMDS.get_or_init(|| serde_json::from_str(include_str!("../data/commands.json")).expect("generated commands.json"))
}

pub fn command_by_id(id: &str) -> Option<&'static CommandDef> {
    commands().iter().find(|c| c.id == id)
}

const NAMED: [&str; 26] = [
    "Enter",
    "Escape",
    "Space",
    "Tab",
    "Backspace",
    "Delete",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
];

fn named_lower(lower: &str) -> Option<&'static str> {
    NAMED.iter().copied().find(|n| n.to_lowercase() == lower)
}

fn alias(lower: &str) -> Option<&'static str> {
    Some(match lower {
        "esc" => "Escape",
        "return" => "Enter",
        "del" => "Delete",
        "up" => "ArrowUp",
        "down" => "ArrowDown",
        "left" => "ArrowLeft",
        "right" => "ArrowRight",
        "spacebar" => "Space",
        "comma" => ",",
        "slash" => "/",
        "period" => ".",
        "plus" => "+",
        _ => return None,
    })
}

const PUNCT: &str = "/?,.;'[]\\-=`!@#$%^&*()_+{}|:\"<>~";

pub fn is_printable_symbol(k: &str) -> bool {
    let mut it = k.chars();
    matches!((it.next(), it.next()), (Some(c), None) if PUNCT.contains(c))
}

fn single_ascii(k: &str, pred: fn(&u8) -> bool) -> bool {
    k.len() == 1 && k.as_bytes().first().is_some_and(pred)
}

/// JS `s.length === 1`: one UTF-16 code unit (a BMP character).
fn is_one_unit(s: &str) -> bool {
    let mut it = s.chars();
    matches!((it.next(), it.next()), (Some(c), None) if (c as u32) < 0x10000)
}

fn norm_key(token: &str) -> Option<String> {
    if is_one_unit(token) {
        let up = token.to_uppercase();
        if single_ascii(&up, u8::is_ascii_uppercase) || single_ascii(&up, u8::is_ascii_digit) {
            return Some(up);
        }
        if is_printable_symbol(token) {
            return Some(token.to_string());
        }
        return None;
    }
    let lower = token.to_lowercase();
    named_lower(&lower).or_else(|| alias(&lower)).map(str::to_string)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chord {
    pub r#mod: bool,
    pub alt: bool,
    pub shift: bool,
    pub key: String,
}

/// Parses one chord ("mod+shift+k", "Ctrl+K", "CmdOrCtrl+K", "?"). None when invalid.
pub fn parse_chord(raw: &str) -> Option<Chord> {
    let s = crate::js::trim(raw);
    if s.is_empty() || crate::js::utf16_len(s) > 40 {
        return None;
    }
    let parts: Vec<&str> = if s == "+" {
        vec!["+"]
    } else if let Some(head) = s.strip_suffix("++") {
        let mut v: Vec<&str> = head.split('+').collect();
        v.push("+");
        v
    } else {
        s.split('+').collect()
    };
    if parts.iter().any(|p| p.is_empty()) {
        return None;
    }
    let mut c = Chord { r#mod: false, alt: false, shift: false, key: String::new() };
    for (i, p) in parts.iter().enumerate() {
        let lower = p.to_lowercase();
        if i + 1 < parts.len() {
            match lower.as_str() {
                "mod" | "ctrl" | "control" | "cmd" | "command" | "cmdorctrl" | "commandorcontrol" | "meta" => {
                    if c.r#mod {
                        return None;
                    }
                    c.r#mod = true;
                }
                "alt" | "option" => {
                    if c.alt {
                        return None;
                    }
                    c.alt = true;
                }
                "shift" => {
                    if c.shift {
                        return None;
                    }
                    c.shift = true;
                }
                _ => return None,
            }
            continue;
        }
        c.key = norm_key(p)?;
    }
    if c.key.is_empty() {
        return None;
    }
    if is_printable_symbol(&c.key) {
        c.shift = false; // the character implies Shift
    }
    Some(c)
}

pub fn format_chord(c: &Chord) -> String {
    let mut parts: Vec<&str> = Vec::new();
    if c.r#mod {
        parts.push("Mod");
    }
    if c.alt {
        parts.push("Alt");
    }
    if c.shift {
        parts.push("Shift");
    }
    parts.push(&c.key);
    parts.join("+")
}

/// Canonical binding ("Mod+Shift+N", "G D") or None when invalid.
pub fn normalize_binding(raw: &str) -> Option<String> {
    let trimmed = crate::js::trim(raw);
    // JS: "".split(/\s+/) is [""], which then fails to parse.
    let steps: Vec<&str> = if trimmed.is_empty() {
        vec![""]
    } else {
        trimmed.split(crate::js::is_js_ws).filter(|s| !s.is_empty()).collect()
    };
    if steps.is_empty() || steps.len() > 2 {
        return None;
    }
    let parsed: Vec<Chord> = steps.iter().map(|s| parse_chord(s)).collect::<Option<_>>()?;
    if parsed.len() == 2 && parsed.iter().any(|p| p.r#mod || p.alt) {
        return None;
    }
    Some(parsed.iter().map(format_chord).collect::<Vec<_>>().join(" "))
}

pub fn is_single_key(binding: &str) -> bool {
    binding.split(' ').all(|s| matches!(parse_chord(s), Some(c) if !c.r#mod && !c.alt))
}

/// The parts of a KeyboardEvent the mapping reads.
#[derive(Debug, Clone)]
pub struct KeyEventLike<'a> {
    pub key: &'a str,
    pub code: &'a str,
    pub ctrl: bool,
    pub meta: bool,
    pub alt: bool,
    pub shift: bool,
}

fn code_letter_or_digit(code: &str) -> Option<String> {
    if let Some(rest) = code.strip_prefix("Key") {
        if single_ascii(rest, u8::is_ascii_uppercase) {
            return Some(rest.to_string());
        }
    }
    let rest = code.strip_prefix("Digit").or_else(|| code.strip_prefix("Numpad"))?;
    single_ascii(rest, u8::is_ascii_digit).then(|| rest.to_string())
}

/// `/^(Digit|Numpad)\d$/`
fn is_digit_code(code: &str) -> bool {
    code.strip_prefix("Digit")
        .or_else(|| code.strip_prefix("Numpad"))
        .is_some_and(|r| single_ascii(r, u8::is_ascii_digit))
}

/// Maps a key event to a chord by character, falling back to the physical key for non-Latin
/// layouts (so Ctrl+K works on a Russian layout).
pub fn chord_from_event(e: &KeyEventLike<'_>, mac: bool) -> Option<Chord> {
    const IGNORED: [&str; 9] =
        ["Control", "Meta", "Alt", "Shift", "AltGraph", "CapsLock", "Dead", "Process", "Unidentified"];
    if IGNORED.contains(&e.key) {
        return None;
    }
    let r#mod = if mac { e.meta } else { e.ctrl };
    let key: Option<String> = if e.key == " " || e.code == "Space" {
        Some("Space".into())
    } else if is_one_unit(e.key) {
        let up = e.key.to_uppercase();
        if single_ascii(&up, u8::is_ascii_uppercase) || single_ascii(&up, u8::is_ascii_digit) {
            Some(up)
        } else if is_printable_symbol(e.key) && !is_digit_code(e.code) {
            Some(e.key.to_string())
        } else {
            code_letter_or_digit(e.code).or_else(|| is_printable_symbol(e.key).then(|| e.key.to_string()))
        }
    } else if NAMED.contains(&e.key) {
        Some(e.key.to_string())
    } else {
        named_lower(&e.key.to_lowercase()).map(str::to_string)
    };
    let key = key?;
    let shift = if is_printable_symbol(&key) { false } else { e.shift };
    Some(Chord { r#mod, alt: e.alt, shift, key })
}

#[derive(Debug, Clone, Default)]
pub struct ShortcutSettings {
    pub fewer_profile: bool,
    pub single_keys: bool,
    pub overrides: HashMap<String, Vec<String>>,
}

impl ShortcutSettings {
    pub fn defaults() -> Self {
        ShortcutSettings { fewer_profile: false, single_keys: true, overrides: HashMap::new() }
    }
}

pub fn resolve_bindings(s: &ShortcutSettings) -> BTreeMap<String, Vec<String>> {
    let mut out = BTreeMap::new();
    for c in commands() {
        let mut b = if c.fixed || !s.fewer_profile { c.defaults.clone() } else { c.fewer.clone() };
        if !c.fixed {
            if let Some(o) = s.overrides.get(&c.id) {
                b = o.clone();
            }
            if !s.single_keys {
                b.retain(|x| !is_single_key(x));
            }
        }
        out.insert(c.id.clone(), b);
    }
    out
}

pub fn scopes_overlap(a: Scope, b: Scope) -> bool {
    if a == b {
        return true;
    }
    if a == Scope::Dialog || b == Scope::Dialog {
        return false;
    }
    a == Scope::App || b == Scope::App
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conflict {
    pub command_id: String,
    pub binding: String,
}

/// Commands in overlapping scopes already using `binding` (or a sequence it prefixes).
/// Results follow the command table order, as in TypeScript.
pub fn find_conflicts(bindings: &BTreeMap<String, Vec<String>>, command_id: &str, binding: &str) -> Vec<Conflict> {
    let Some(me) = command_by_id(command_id) else { return Vec::new() };
    let mut out = Vec::new();
    for c in commands() {
        if c.id == command_id || !scopes_overlap(me.scope, c.scope) {
            continue;
        }
        for b in bindings.get(&c.id).map(Vec::as_slice).unwrap_or_default() {
            let clash = b == binding || b.starts_with(&format!("{binding} ")) || binding.starts_with(&format!("{b} "));
            if clash {
                out.push(Conflict { command_id: c.id.clone(), binding: b.clone() });
            }
        }
    }
    out
}
