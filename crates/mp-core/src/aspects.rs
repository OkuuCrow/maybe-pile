//! Sub-rating aggregation. Port of `src/domain/aspects.ts`; vectors in `tests/golden/aspects.json`.
//! Values use the stored 1–10 scale; the overall rating is never computed from aspects.

use crate::js;
use std::collections::BTreeMap;

pub const MAX_ACTIVE_ASPECTS: usize = 6;
pub const ASPECT_NAME_MAX: usize = 40;

fn valid(x: f64) -> bool {
    (1.0..=10.0).contains(&x)
}

/// Mean of the present values; missing or out-of-range values are ignored, never zero.
pub fn aspect_average(values: &[Option<f64>]) -> Option<f64> {
    let v: Vec<f64> = values.iter().flatten().copied().filter(|x| valid(*x)).collect();
    if v.is_empty() {
        return None;
    }
    // Left-to-right sum, like Array.prototype.reduce, so rounding is identical.
    let sum = v.iter().fold(0.0, |a, b| a + b);
    Some(sum / v.len() as f64)
}

/// Suggested overall rating (integer 1–10), or None with fewer than two values. Rounds half up.
pub fn aspect_suggestion(values: &[Option<f64>]) -> Option<i64> {
    let present: Vec<Option<f64>> = values.iter().flatten().copied().filter(|x| valid(*x)).map(Some).collect();
    if present.len() < 2 {
        return None;
    }
    let avg = aspect_average(&present)?;
    Some(((avg + 0.5).floor()).clamp(1.0, 10.0) as i64)
}

/// "Average of your aspects: 4 stars" (star scale, one decimal when not whole).
pub fn suggestion_text(values: &[Option<f64>]) -> Option<String> {
    aspect_suggestion(values)?;
    let avg = aspect_average(values)?;
    let stars = avg / 2.0;
    let shown = if stars % 1.0 == 0.0 { js::to_fixed(stars, 0) } else { js::to_fixed(stars, 1) };
    Some(format!("Average of your aspects: {shown} stars"))
}

#[derive(Debug, Clone, PartialEq)]
pub struct GroupAverage {
    pub avg: f64,
    pub count: u64,
}

/// Per-group, per-aspect averages for Stats (invalid values ignored, no divide-by-zero).
pub fn aspect_averages(rows: &[(String, String, f64)]) -> BTreeMap<String, BTreeMap<String, GroupAverage>> {
    let mut acc: BTreeMap<String, BTreeMap<String, (f64, u64)>> = BTreeMap::new();
    for (group, aspect, value) in rows {
        if !valid(*value) {
            continue;
        }
        let e = acc.entry(group.clone()).or_default().entry(aspect.clone()).or_insert((0.0, 0));
        e.0 += value;
        e.1 += 1;
    }
    acc.into_iter()
        .map(|(g, m)| {
            let inner =
                m.into_iter().map(|(id, (sum, count))| (id, GroupAverage { avg: sum / count as f64, count })).collect();
            (g, inner)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suggestion_text_uses_the_star_scale() {
        assert_eq!(suggestion_text(&[Some(8.0), Some(9.0)]).as_deref(), Some("Average of your aspects: 4.3 stars"));
        assert_eq!(suggestion_text(&[Some(8.0), Some(8.0)]).as_deref(), Some("Average of your aspects: 4 stars"));
        assert_eq!(suggestion_text(&[Some(8.0)]), None);
    }

    #[test]
    fn per_group_averages() {
        let rows = vec![
            ("movie".to_string(), "a".to_string(), 8.0),
            ("movie".to_string(), "a".to_string(), 6.0),
            ("movie".to_string(), "b".to_string(), 0.0),
            ("game".to_string(), "a".to_string(), 10.0),
        ];
        let m = aspect_averages(&rows);
        assert_eq!(m["movie"]["a"], GroupAverage { avg: 7.0, count: 2 });
        assert!(!m["movie"].contains_key("b"));
        assert_eq!(m["game"]["a"], GroupAverage { avg: 10.0, count: 1 });
        assert!(aspect_averages(&[]).is_empty());
    }
}
