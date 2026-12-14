//! Gaps finder. Port of `src/domain/gaps.ts`; vectors in `tests/golden/gaps.json`.
//! Unknown totals, unknown air dates, future and skipped episodes are never gaps; `today` is
//! injected (local YYYY-MM-DD).

use crate::js;
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};

#[derive(Debug, Clone)]
pub struct GapEpisode {
    pub number: i64,
    pub title: Option<String>,
    pub air_date: Option<String>,
    pub watched: bool,
    pub skipped: bool,
    pub id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GapSeason {
    pub number: i64,
    pub episodes: Vec<GapEpisode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum GapKind {
    Hole,
    MissingSeason,
    Aired,
    Special,
    Series,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gap {
    pub key: String,
    pub kind: GapKind,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub episode_count: usize,
    pub label: String,
    pub episode_id: Option<String>,
}

pub struct GapOptions<'a> {
    pub today: &'a str,
    pub include_specials: bool,
    pub dismissed: Option<&'a HashSet<String>>,
}

fn is_digits(s: &str, n: usize) -> bool {
    s.len() == n && s.bytes().all(|b| b.is_ascii_digit())
}

/// Is a (possibly partial) air date entirely before `today`?
pub fn aired_before(air_date: Option<&str>, today: &str) -> bool {
    let Some(d) = air_date.filter(|d| !d.is_empty()) else { return false };
    let parts: Vec<&str> = d.split('-').collect();
    match parts.as_slice() {
        [y, m, day] if is_digits(y, 4) && is_digits(m, 2) && is_digits(day, 2) => d < today,
        [y, m] if is_digits(y, 4) && is_digits(m, 2) => format!("{d}-31").as_str() < today,
        [y] if is_digits(y, 4) => format!("{d}-12-31").as_str() < today,
        _ => false,
    }
}

fn code(s: i64, e: i64) -> String {
    if s == 0 {
        format!("Special {e}")
    } else {
        format!("S{s}E{e}")
    }
}

fn with_title(base: String, title: &Option<String>) -> String {
    match title {
        Some(t) if !t.is_empty() => format!("{base} · {t}"),
        _ => base,
    }
}

pub fn find_episode_gaps(seasons: &[GapSeason], opts: &GapOptions<'_>) -> Vec<Gap> {
    let mut out = Vec::new();
    let mut sorted: Vec<&GapSeason> = seasons.iter().collect();
    sorted.sort_by_key(|s| s.number); // stable, like Array.prototype.sort
    let regular: Vec<&GapSeason> = sorted.iter().copied().filter(|s| s.number > 0).collect();

    let mut latest: Option<(i64, i64)> = None;
    for s in &regular {
        for e in &s.episodes {
            if e.watched {
                let better = match latest {
                    None => true,
                    Some((ls, le)) => s.number > ls || (s.number == ls && e.number > le),
                };
                if better {
                    latest = Some((s.number, e.number));
                }
            }
        }
    }

    let watched_seasons: Vec<i64> =
        regular.iter().filter(|s| s.episodes.iter().any(|e| e.watched)).map(|s| s.number).collect();
    let first_watched = watched_seasons.iter().min().copied();
    let last_watched = watched_seasons.iter().max().copied();
    let mut missing = BTreeSet::new();

    for s in &regular {
        let mut eps: Vec<&GapEpisode> = s.episodes.iter().collect();
        eps.sort_by_key(|e| e.number);
        let any_watched = eps.iter().any(|e| e.watched);
        let all_untouched = !eps.is_empty() && eps.iter().all(|e| !e.watched && !e.skipped);
        if let (Some(fw), Some(lw)) = (first_watched, last_watched) {
            if s.number > fw && s.number < lw && all_untouched {
                missing.insert(s.number);
                let n = eps.len();
                out.push(Gap {
                    key: format!("season:{}", s.number),
                    kind: GapKind::MissingSeason,
                    season: Some(s.number),
                    episode: None,
                    episode_count: n,
                    label: format!("Season {} not watched ({n} episode{})", s.number, if n == 1 { "" } else { "s" }),
                    episode_id: None,
                });
                continue;
            }
        }
        if any_watched {
            let last_here = eps.iter().filter(|e| e.watched).map(|e| e.number).max().unwrap_or(i64::MIN);
            for e in &eps {
                if e.number < last_here && !e.watched && !e.skipped {
                    out.push(Gap {
                        key: format!("ep:{}:{}", s.number, e.number),
                        kind: GapKind::Hole,
                        season: Some(s.number),
                        episode: Some(e.number),
                        episode_count: 1,
                        label: format!("{} skipped over", with_title(code(s.number, e.number), &e.title)),
                        episode_id: e.id.clone(),
                    });
                }
            }
        }
    }

    if let Some((ls, le)) = latest {
        for s in &regular {
            if s.number < ls || missing.contains(&s.number) {
                continue;
            }
            let mut eps: Vec<&GapEpisode> = s.episodes.iter().collect();
            eps.sort_by_key(|e| e.number);
            for e in eps {
                let after = s.number > ls || e.number > le;
                if after && !e.watched && !e.skipped && aired_before(e.air_date.as_deref(), opts.today) {
                    out.push(Gap {
                        key: format!("ep:{}:{}", s.number, e.number),
                        kind: GapKind::Aired,
                        season: Some(s.number),
                        episode: Some(e.number),
                        episode_count: 1,
                        label: format!("{} has aired", with_title(code(s.number, e.number), &e.title)),
                        episode_id: e.id.clone(),
                    });
                }
            }
        }
    }

    if opts.include_specials {
        if let Some(sp) = sorted.iter().find(|s| s.number == 0) {
            for e in &sp.episodes {
                if !e.watched && !e.skipped && aired_before(e.air_date.as_deref(), opts.today) {
                    out.push(Gap {
                        key: format!("ep:0:{}", e.number),
                        kind: GapKind::Special,
                        season: Some(0),
                        episode: Some(e.number),
                        episode_count: 1,
                        label: format!("{} not watched", with_title(code(0, e.number), &e.title)),
                        episode_id: e.id.clone(),
                    });
                }
            }
        }
    }

    match opts.dismissed {
        Some(d) => out.into_iter().filter(|g| !d.contains(&g.key)).collect(),
        None => out,
    }
}

#[derive(Debug, Clone)]
pub struct SeriesEntry {
    pub item_id: String,
    pub title: String,
    pub position: Option<f64>,
    pub finished: bool,
}

/// Book series / franchise: unfinished entries positioned before the furthest finished one.
pub fn find_series_gaps(entries: &[SeriesEntry], dismissed: Option<&HashSet<String>>) -> Vec<Gap> {
    let positioned: Vec<(&SeriesEntry, f64)> = entries.iter().filter_map(|e| e.position.map(|p| (e, p))).collect();
    let furthest = positioned.iter().filter(|(e, _)| e.finished).map(|(_, p)| *p).fold(f64::NEG_INFINITY, f64::max);
    if furthest == f64::NEG_INFINITY {
        return Vec::new();
    }
    let mut open: Vec<(&SeriesEntry, f64)> =
        positioned.into_iter().filter(|(e, p)| !e.finished && *p < furthest).collect();
    open.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    open.into_iter()
        .map(|(e, p)| {
            let pos = if p == p.trunc() { js::number_to_string(p) } else { js::to_fixed(p, 1) };
            Gap {
                key: format!("series:{}", e.item_id),
                kind: GapKind::Series,
                season: None,
                episode: None,
                episode_count: 1,
                label: format!("#{pos} {} not finished", e.title),
                episode_id: None,
            }
        })
        .filter(|g| !dismissed.is_some_and(|d| d.contains(&g.key)))
        .collect()
}

/// Badge text ("2 gaps"); missing seasons count once.
pub fn gap_count_label(n: usize) -> String {
    if n == 1 {
        "1 gap".into()
    } else {
        format!("{n} gaps")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ep(n: i64, watched: bool, skipped: bool) -> GapEpisode {
        GapEpisode { number: n, title: None, air_date: None, watched, skipped, id: None }
    }

    #[test]
    fn air_date_comparison() {
        assert!(aired_before(Some("2026-01-01"), "2026-01-02"));
        assert!(!aired_before(Some("2026-01-02"), "2026-01-02"));
        assert!(aired_before(Some("2026-01"), "2026-02-01"));
        assert!(!aired_before(Some("2026-01"), "2026-01-31"));
        assert!(!aired_before(None, "2026-01-01"));
        assert!(!aired_before(Some("garbage"), "2026-01-01"));
    }

    #[test]
    fn dismissed_and_missing_seasons() {
        let s = vec![GapSeason {
            number: 1,
            episodes: vec![ep(1, true, false), ep(2, false, false), ep(3, false, false), ep(4, true, false)],
        }];
        let all = find_episode_gaps(&s, &GapOptions { today: "2026-01-01", include_specials: false, dismissed: None });
        assert_eq!(all.iter().map(|g| g.key.as_str()).collect::<Vec<_>>(), ["ep:1:2", "ep:1:3"]);
        let d: HashSet<String> = ["ep:1:2".to_string()].into();
        let left =
            find_episode_gaps(&s, &GapOptions { today: "2026-01-01", include_specials: false, dismissed: Some(&d) });
        assert_eq!(left.iter().map(|g| g.key.as_str()).collect::<Vec<_>>(), ["ep:1:3"]);

        let m = vec![
            GapSeason { number: 1, episodes: vec![ep(1, true, false)] },
            GapSeason { number: 2, episodes: vec![ep(1, false, false), ep(2, false, false), ep(3, false, false)] },
            GapSeason { number: 3, episodes: vec![ep(1, true, false)] },
        ];
        let g = find_episode_gaps(&m, &GapOptions { today: "2026-01-01", include_specials: false, dismissed: None });
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].kind, GapKind::MissingSeason);
        assert_eq!(g[0].episode_count, 3);
        assert_eq!(g[0].label, "Season 2 not watched (3 episodes)");
    }

    #[test]
    fn stays_fast_on_thousands_of_episodes() {
        let big: Vec<GapSeason> = (0..40)
            .map(|s| GapSeason {
                number: s + 1,
                episodes: (0..100)
                    .map(|e| GapEpisode {
                        number: e + 1,
                        title: None,
                        air_date: Some("2020-01-01".into()),
                        watched: (s * 100 + e) % 3 != 0,
                        skipped: false,
                        id: None,
                    })
                    .collect(),
            })
            .collect();
        let t = std::time::Instant::now();
        let gaps =
            find_episode_gaps(&big, &GapOptions { today: "2026-01-01", include_specials: true, dismissed: None });
        assert!(t.elapsed().as_millis() < 200);
        assert!(gaps.len() > 1000);
    }
}
