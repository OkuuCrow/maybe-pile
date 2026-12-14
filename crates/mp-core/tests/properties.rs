//! Property tests for the ported parsers (Part 3 §8): round trips, idempotence, no panics.

use mp_core::{resume_point as rp, shortcuts as sc, tags, time};
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(2000))]

    /// Every valid resume point formats to h:mm:ss and parses back to itself.
    #[test]
    fn resume_format_parse_round_trip(secs in 0i64..=rp::RESUME_MAX_SECONDS) {
        let text = rp::format_resume(secs as f64);
        prop_assert_eq!(rp::parse_resume_input(&text).seconds(), Some(secs));
    }

    /// Arbitrary input never panics, and accepted values are always within 0 … 24 h.
    #[test]
    fn resume_parse_is_total_and_bounded(s in r"\PC{0,24}") {
        if let Some(v) = rp::parse_resume_input(&s).seconds() {
            prop_assert!((0..=rp::RESUME_MAX_SECONDS).contains(&v));
        }
    }

    /// Cleaning is idempotent, never longer than the cap, and keys are stable under cleaning.
    #[test]
    fn tag_clean_is_idempotent(s in r"\PC{0,80}") {
        let once = tags::clean_tag_name(&s);
        prop_assert_eq!(tags::clean_tag_name(&once), once.clone());
        prop_assert!(once.chars().count() <= tags::TAG_MAX_LENGTH);
        prop_assert!(!once.starts_with(' ') && !once.ends_with(' '));
        prop_assert_eq!(tags::tag_key(&once), tags::tag_key(&tags::clean_tag_name(&once)));
    }

    /// A normalized binding normalizes to itself (canonical form is a fixed point).
    #[test]
    fn binding_normalization_is_a_fixed_point(s in "(Mod|Ctrl|Shift|Alt|ctrl|shift)?[+]?[a-zA-Z0-9/?,.;+ ]{0,4}( [a-z])?") {
        if let Some(b) = sc::normalize_binding(&s) {
            prop_assert_eq!(sc::normalize_binding(&b), Some(b.clone()));
        }
    }

    /// ISO timestamps round-trip across centuries, leap days and negative epochs.
    #[test]
    fn iso_round_trip(ms in -2_208_988_800_000i64..=7_258_118_400_000i64) {
        prop_assert_eq!(time::millis_from_iso(&time::iso_from_millis(ms)), Some(ms));
    }
}
