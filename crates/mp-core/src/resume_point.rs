//! Movie resume point: parsing, formatting and progress math.
//! Port of `src/domain/resume-point.ts`; golden vectors in `tests/golden/resume-point.json`.

use crate::js;
use regex::Regex;
use serde::Serialize;
use std::sync::OnceLock;

pub const RESUME_MAX_SECONDS: i64 = 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum ParseResult {
    Ok { ok: bool, seconds: i64 },
    Err { ok: bool, message: &'static str },
}

impl ParseResult {
    fn ok(seconds: i64) -> Self {
        ParseResult::Ok { ok: true, seconds }
    }
    fn err(message: &'static str) -> Self {
        ParseResult::Err { ok: false, message }
    }
    pub fn seconds(&self) -> Option<i64> {
        match self {
            ParseResult::Ok { seconds, .. } => Some(*seconds),
            ParseResult::Err { .. } => None,
        }
    }
}

fn unit_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        let ws = format!("[{}]*", js::JS_WS_CLASS);
        let pattern = format!(
            r"^(?:([0-9]+(?:\.[0-9]+)?){ws}h(?:ours?|rs?)?)?{ws}(?:([0-9]+(?:\.[0-9]+)?){ws}m(?:in(?:utes?|s)?)?)?{ws}(?:([0-9]+){ws}s(?:ec(?:onds?|s)?)?)?$"
        );
        Regex::new(&pattern).expect("static pattern")
    })
}

fn all_ascii_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

/// `Number(s)` for a string of ASCII digits with an optional `.digits` part.
fn num(s: &str) -> f64 {
    s.parse::<f64>().unwrap_or(f64::NAN)
}

pub fn parse_resume_input(raw: &str) -> ParseResult {
    let s = js::trim(raw).to_lowercase();
    if s.is_empty() {
        return ParseResult::err("Enter a time, for example 1:12:30 or 72m.");
    }
    if js::utf16_len(&s) > 20 {
        return ParseResult::err("That time is too long to read.");
    }
    let mut seconds: Option<f64> = None;

    let colon: Vec<&str> = s.split(':').collect();
    if (2..=3).contains(&colon.len()) && colon.iter().all(|p| all_ascii_digits(p)) {
        let nums: Vec<f64> = colon.iter().map(|p| num(p)).collect();
        if nums.len() == 3 {
            let (h, m, sec) = (nums[0], nums[1], nums[2]);
            if m > 59.0 || sec > 59.0 {
                return ParseResult::err("Minutes and seconds must be 0–59 in h:mm:ss.");
            }
            seconds = Some(h * 3600.0 + m * 60.0 + sec);
        } else {
            let (m, sec) = (nums[0], nums[1]);
            if sec > 59.0 {
                return ParseResult::err("Seconds must be 0–59.");
            }
            seconds = Some(m * 60.0 + sec);
        }
    } else if all_ascii_digits(&s) {
        seconds = Some(num(&s) * 60.0);
    } else if let Some(c) = unit_re().captures(&s) {
        let (h, m, sec) = (c.get(1), c.get(2), c.get(3));
        if h.is_some() || m.is_some() || sec.is_some() {
            let v = |g: Option<regex::Match<'_>>| g.map(|x| num(x.as_str())).unwrap_or(0.0);
            seconds = Some(js::math_round(v(h) * 3600.0 + v(m) * 60.0 + v(sec)));
        }
    }
    match seconds {
        Some(x) if x.is_finite() => {
            if x > RESUME_MAX_SECONDS as f64 {
                ParseResult::err("A resume point can be at most 24 hours.")
            } else {
                ParseResult::ok(x as i64)
            }
        }
        _ => ParseResult::err("Use a time like 1:12:30, 72:30, 1h12m, 72m or 4350s."),
    }
}

/// Always h:mm:ss ("0:05:00", "1:12:30").
pub fn format_resume(seconds: f64) -> String {
    let s = js::math_round(seconds).max(0.0) as i64;
    format!("{}:{:02}:{:02}", s / 3600, (s % 3600) / 60, s % 60)
}

/// Spoken form for screen readers: "1 hour 12 minutes 30 seconds".
pub fn spoken_resume(seconds: f64) -> String {
    let s = js::math_round(seconds).max(0.0) as i64;
    let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60);
    let mut parts = Vec::new();
    let plural = |n: i64| if n == 1 { "" } else { "s" };
    if h != 0 {
        parts.push(format!("{h} hour{}", plural(h)));
    }
    if m != 0 {
        parts.push(format!("{m} minute{}", plural(m)));
    }
    if sec != 0 || parts.is_empty() {
        parts.push(format!("{sec} second{}", plural(sec)));
    }
    parts.join(" ")
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeProgress {
    pub seconds: f64,
    pub label: String,
    pub percent: Option<f64>,
    pub remaining_seconds: Option<f64>,
    pub beyond_runtime: bool,
}

pub fn resume_progress(seconds: f64, runtime_minutes: Option<f64>) -> ResumeProgress {
    let runtime = runtime_minutes.filter(|m| *m > 0.0).map(|m| m * 60.0);
    let label = format_resume(seconds);
    match runtime {
        None => ResumeProgress { seconds, label, percent: None, remaining_seconds: None, beyond_runtime: false },
        Some(rt) => ResumeProgress {
            seconds,
            label,
            percent: Some(js::math_round(seconds / rt * 100.0).min(100.0)),
            remaining_seconds: Some((rt - seconds).max(0.0)),
            beyond_runtime: seconds > rt,
        },
    }
}

/// "Paused at 1:12:30 — 58%" / "Paused at 1:12:30".
pub fn resume_summary(p: &ResumeProgress) -> String {
    match p.percent {
        None => format!("Paused at {}", p.label),
        Some(pct) => format!("Paused at {} — {}%", p.label, js::number_to_string(pct)),
    }
}

/// Planned and On hold movies get a suggestion to move to In Progress; others get none.
pub fn resume_status_suggestion(status: &str, seconds: f64) -> Option<&'static str> {
    if seconds <= 0.0 {
        return None;
    }
    matches!(status, "planned" | "on_hold").then_some("in_progress")
}

#[derive(Debug, Clone)]
pub struct PositionEvent {
    pub value: Option<i64>,
    pub at: String,
    pub seq: i64,
}

/// Current resume point of one pass: latest wins, a null value clears, a later viewing clears.
pub fn current_resume(events: &[PositionEvent], last_viewing_at: Option<&str>) -> Option<i64> {
    let mut best: Option<&PositionEvent> = None;
    for e in events {
        let better = match best {
            None => true,
            Some(b) => e.at > b.at || (e.at == b.at && e.seq > b.seq),
        };
        if better {
            best = Some(e);
        }
    }
    let best = best?;
    let value = best.value?;
    if matches!(last_viewing_at, Some(v) if v > best.at.as_str()) {
        return None;
    }
    Some(value)
}

/// Quick-adjust helper (+/- minutes), clamped to 0 … 24 h.
pub fn adjust_resume(seconds: i64, delta_minutes: i64) -> i64 {
    (seconds + delta_minutes * 60).clamp(0, RESUME_MAX_SECONDS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn helpers_match_typescript_tests() {
        assert_eq!(resume_summary(&resume_progress(4350.0, Some(125.0))), "Paused at 1:12:30 — 58%");
        assert_eq!(resume_summary(&resume_progress(4350.0, None)), "Paused at 1:12:30");
        assert_eq!(spoken_resume(4350.0), "1 hour 12 minutes 30 seconds");
        assert_eq!(spoken_resume(0.0), "0 seconds");
        assert_eq!(spoken_resume(61.0), "1 minute 1 second");
        assert_eq!(adjust_resume(60, -5), 0);
        assert_eq!(adjust_resume(86_000, 15), 86_400);
        assert_eq!(adjust_resume(600, 5), 900);
    }

    #[test]
    fn current_resume_rules() {
        let ev = |v: Option<i64>, at: &str, seq| PositionEvent { value: v, at: at.into(), seq };
        let base = vec![ev(Some(600), "2026-01-01T10:00:00Z", 1), ev(Some(1200), "2026-01-02T10:00:00Z", 2)];
        assert_eq!(current_resume(&base, None), Some(1200));
        let mut cleared = base.clone();
        cleared.push(ev(None, "2026-01-03T10:00:00Z", 3));
        assert_eq!(current_resume(&cleared, None), None);
        assert_eq!(current_resume(&base, Some("2026-01-05T00:00:00Z")), None);
        assert_eq!(current_resume(&base, Some("2026-01-01T00:00:00Z")), Some(1200));
        assert_eq!(current_resume(&[ev(Some(5), "x", 2), ev(Some(9), "x", 1)], None), Some(5));
        assert_eq!(current_resume(&[], None), None);
    }
}
