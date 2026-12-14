//! `mp-helper --reminder-check --data-dir <absolute path> [--dry-run]`
//!
//! Launched by the OS scheduler (Windows Task Scheduler / systemd user timer), never by the
//! installer. Prints one line of JSON (no paths, no titles) and exits with the helper codes.
#![forbid(unsafe_code)]

use mp_helper::{exit, parse_args, run, Deliverer, NotPortedPlanner, Options};

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let Some(args) = parse_args(&argv) else {
        eprintln!("usage: mp-helper --reminder-check --data-dir <absolute path> [--dry-run]");
        std::process::exit(exit::BAD_ARGS);
    };
    let Some(data_dir) = args.data_dir else {
        eprintln!("mp-helper: --data-dir is required");
        std::process::exit(exit::BAD_ARGS);
    };
    let deliverer: Box<dyn Deliverer> =
        if cfg!(target_os = "linux") { Box::new(mp_helper::NotifySend) } else { Box::new(mp_helper::Unsupported) };
    let now_iso = mp_db::now_iso();
    let holder = format!("helper:{}:{now_iso}", std::process::id());
    let r = run(&Options {
        data_dir: &data_dir,
        now_iso,
        dry_run: args.dry_run,
        planner: &NotPortedPlanner,
        deliverer: deliverer.as_ref(),
        holder,
    });
    println!(
        "{{\"code\":{},\"delivered\":{},\"checkedLibraries\":{},\"reason\":{},\"planner\":\"not-ported\"}}",
        r.code,
        r.delivered,
        r.checked_libraries,
        r.reason.map(|s| format!("\"{s}\"")).unwrap_or_else(|| "null".into())
    );
    std::process::exit(r.code);
}
