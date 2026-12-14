//! The shared TypeScript ↔ Kotlin golden vectors (`tests/golden/*.json`), consumed unchanged.
//! If a Rust result differs, the Rust port is wrong unless the vector is proven buggy.

use mp_core::{aspects, gaps, resume_point as rp, shortcuts as sc, tags};
use serde_json::Value;
use std::path::PathBuf;

fn golden(name: &str) -> Value {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/golden").join(format!("{name}.json"));
    serde_json::from_str(&std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))).unwrap()
}

fn s(v: &Value) -> &str {
    v.as_str().expect("string")
}

fn opt_f64(v: &Value) -> Option<f64> {
    v.as_f64()
}

#[test]
fn resume_point_vectors() {
    let g = golden("resume-point");
    let mut n = 0;
    for c in g["parse"].as_array().unwrap() {
        let r = rp::parse_resume_input(s(&c["input"]));
        if c["error"].as_bool() == Some(true) {
            assert_eq!(r.seconds(), None, "{c}");
        } else {
            assert_eq!(r.seconds(), c["seconds"].as_i64(), "{c}");
        }
        n += 1;
    }
    for c in g["format"].as_array().unwrap() {
        assert_eq!(rp::format_resume(c["seconds"].as_f64().unwrap()), s(&c["text"]), "{c}");
        n += 1;
    }
    for c in g["progress"].as_array().unwrap() {
        let p = rp::resume_progress(c["seconds"].as_f64().unwrap(), opt_f64(&c["runtimeMinutes"]));
        assert_eq!(p.percent, opt_f64(&c["percent"]), "{c}");
        assert_eq!(p.remaining_seconds, opt_f64(&c["remainingSeconds"]), "{c}");
        assert_eq!(p.beyond_runtime, c["beyondRuntime"].as_bool().unwrap(), "{c}");
        n += 1;
    }
    for c in g["suggest"].as_array().unwrap() {
        let r = rp::resume_status_suggestion(s(&c["status"]), c["seconds"].as_f64().unwrap());
        assert_eq!(r, c["suggested"].as_str(), "{c}");
        n += 1;
    }
    assert!(n > 30, "only {n} vectors");
}

#[test]
fn aspect_vectors() {
    let g = golden("aspects");
    for c in g["cases"].as_array().unwrap() {
        let values: Vec<Option<f64>> = c["values"].as_array().unwrap().iter().map(Value::as_f64).collect();
        match c["average"].as_f64() {
            None => assert_eq!(aspects::aspect_average(&values), None, "{c}"),
            Some(want) => {
                let got = aspects::aspect_average(&values).unwrap();
                assert!((got - want).abs() < 1e-10, "{c}: {got}");
            }
        }
        assert_eq!(aspects::aspect_suggestion(&values), c["suggestion"].as_i64(), "{c}");
    }
}

fn seasons(v: &Value) -> Vec<gaps::GapSeason> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|x| gaps::GapSeason {
            number: x["number"].as_i64().unwrap(),
            episodes: x["episodes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|e| gaps::GapEpisode {
                    number: e[0].as_i64().unwrap(),
                    title: None,
                    air_date: e[1].as_str().map(str::to_string),
                    watched: e[2] == "w",
                    skipped: e[2] == "s",
                    id: None,
                })
                .collect(),
        })
        .collect()
}

fn keys(v: &Value) -> Vec<String> {
    v.as_array().unwrap().iter().map(|x| s(x).to_string()).collect()
}

#[test]
fn gap_vectors() {
    let g = golden("gaps");
    for c in g["cases"].as_array().unwrap() {
        let opts = gaps::GapOptions {
            today: s(&c["today"]),
            include_specials: c["includeSpecials"].as_bool().unwrap(),
            dismissed: None,
        };
        let got: Vec<String> =
            gaps::find_episode_gaps(&seasons(&c["seasons"]), &opts).into_iter().map(|x| x.key).collect();
        assert_eq!(got, keys(&c["expected"]), "{}", c["name"]);
    }
    for c in g["series"].as_array().unwrap() {
        let entries: Vec<gaps::SeriesEntry> = c["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| gaps::SeriesEntry {
                item_id: s(&e[0]).into(),
                title: s(&e[0]).into(),
                position: e[1].as_f64(),
                finished: e[2].as_bool().unwrap(),
            })
            .collect();
        let got: Vec<String> = gaps::find_series_gaps(&entries, None).into_iter().map(|x| x.key).collect();
        assert_eq!(got, keys(&c["expected"]), "{}", c["name"]);
    }
}

#[test]
fn tag_vectors() {
    let g = golden("tags");
    for c in g["clean"].as_array().unwrap() {
        assert_eq!(tags::clean_tag_name(s(&c["input"])), s(&c["name"]), "{c}");
    }
    for p in g["sameKey"].as_array().unwrap() {
        let (a, b) = (s(&p[0]), s(&p[1]));
        assert_eq!(tags::tag_key(&tags::clean_tag_name(a)), tags::tag_key(&tags::clean_tag_name(b)), "{p}");
    }
    for p in g["differentKey"].as_array().unwrap() {
        assert_ne!(tags::tag_key(s(&p[0])), tags::tag_key(s(&p[1])), "{p}");
    }
}

#[test]
fn shortcut_vectors() {
    let g = golden("shortcuts");
    for c in g["normalize"].as_array().unwrap() {
        assert_eq!(sc::normalize_binding(s(&c["input"])).as_deref(), c["binding"].as_str(), "{c}");
    }
    for c in g["events"].as_array().unwrap() {
        let e = sc::KeyEventLike {
            key: s(&c["key"]),
            code: s(&c["code"]),
            ctrl: c["ctrl"].as_bool().unwrap(),
            meta: false,
            alt: c["alt"].as_bool().unwrap(),
            shift: c["shift"].as_bool().unwrap(),
        };
        let got = sc::chord_from_event(&e, false).map(|ch| sc::format_chord(&ch));
        assert_eq!(got.as_deref(), c["chord"].as_str(), "{c}");
    }
    let defaults = sc::resolve_bindings(&sc::ShortcutSettings::defaults());
    for c in g["conflicts"].as_array().unwrap() {
        let got: Vec<String> = sc::find_conflicts(&defaults, s(&c["command"]), s(&c["binding"]))
            .into_iter()
            .map(|x| x.command_id)
            .collect();
        assert_eq!(got, keys(&c["expected"]), "{c}");
    }
}
