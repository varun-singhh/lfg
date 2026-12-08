//! The menu-bar item. Like Wi-Fi or AirDrop: one click shows what matters now and the few actions worth
//! taking from anywhere. The engine is never called while a lock is held on the main thread.

use std::sync::Mutex;

use tauri::{
    image::Image,
    menu::{IconMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, Runtime,
};

use crate::engine::Engine;
use crate::spark;

const TRAY_ID: &str = "lfg-tray";

/// What the menu shows; refreshed by the status thread.
#[derive(Clone, Debug, PartialEq)]
pub struct TrayStatus {
    pub active: u64,
    pub live: u64,
    pub needs_you: u64,
    pub memory_level: String,
    pub memory_trend: String,
    /// Memory used as a fraction of RAM, oldest first (about the last ten minutes).
    pub memory_series: Vec<f64>,
    pub memory_used_gb: f64,
    pub memory_total_gb: f64,
    /// Claude Code cost per day, the last 14 days; empty until the usage cache is ready.
    pub usage_series: Vec<f64>,
    pub usage_today: f64,
    pub usage_week: f64,
    pub awake: bool,
}

impl Default for TrayStatus {
    fn default() -> Self {
        TrayStatus {
            active: 0,
            live: 0,
            needs_you: 0,
            memory_level: "normal".into(),
            memory_trend: "steady".into(),
            memory_series: vec![],
            memory_used_gb: 0.0,
            memory_total_gb: 0.0,
            usage_series: vec![],
            usage_today: 0.0,
            usage_week: 0.0,
            awake: false,
        }
    }
}

pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let menu = build_menu(app, &TrayStatus::default())?;
    let icon = Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon) // monochrome: macOS tints it for light and dark menu bars
        .tooltip("LFG")
        .menu(&menu)
        .show_menu_on_left_click(true) // macOS convention: a click opens the menu
        .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
        .build(app)?;
    Ok(())
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        "open" => open_page(app, "sessions"),
        "needs" | "overview" => open_page(app, "inbox"),
        "memory" => open_page(app, "power"),
        "usage" => open_page(app, "usage"),
        "quick" => {
            show_window(app);
            quick_ask(app);
        }
        "new-workspace" => {
            show_window(app);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.eval("window.dispatchEvent(new CustomEvent('lfg-open-workspace'))");
            }
        }
        "wake" => engine_post_async(app, "/api/save/desktop_keep_awake_for", r#"{"minutes":60}"#),
        "sleep" => engine_post_async(app, "/api/save/desktop_allow_sleep", "{}"),
        "activity" => engine_post_async(
            app,
            "/api/save/desktop_memory_action",
            r#"{"action":"reveal_activity_monitor","confirmed":true}"#,
        ),
        "quit" => app.exit(0),
        _ => {}
    }
}

fn build_menu<R: Runtime>(app: &AppHandle<R>, s: &TrayStatus) -> tauri::Result<Menu<R>> {
    let plural = |n: u64, word: &str| format!("{n} {word}{}", if n == 1 { "" } else { "s" });
    let header = MenuItem::with_id(
        app,
        "status",
        format!("LFG · {} · {}", plural(s.active, "active session"), plural(s.live, "live")),
        false,
        None::<&str>,
    )?;
    let needs = MenuItem::with_id(
        app,
        "needs",
        if s.needs_you == 0 {
            "Nothing needs you".to_string()
        } else {
            format!("● {} need{} you", s.needs_you, if s.needs_you == 1 { "s" } else { "" })
        },
        true,
        None::<&str>,
    )?;
    let level = match s.memory_level.as_str() {
        "critical" => "Critical",
        "warning" => "Warning",
        _ => "Normal",
    };
    let trend = match s.memory_trend.as_str() {
        "rising" => " · rising",
        "easing" => " · easing",
        _ => "",
    };
    // Two live mini-graphs, like the menu-bar items in Control Center.
    let mem_color = match s.memory_level.as_str() {
        "critical" => spark::RED,
        "warning" => spark::AMBER,
        _ => spark::GREEN,
    };
    let mem_img = Image::new_owned(spark::draw(&s.memory_series, Some(1.0), mem_color), spark::W, spark::H);
    let mem_text = if s.memory_total_gb > 0.0 {
        format!("Memory  {:.1} of {:.0} GB · {level}{trend}", s.memory_used_gb, s.memory_total_gb)
    } else {
        format!("Memory  {level}{trend}")
    };
    let memory = IconMenuItem::with_id(app, "memory", mem_text, true, Some(mem_img), None::<&str>)?;
    let usage_text = if s.usage_series.is_empty() {
        "Claude usage  adding up…".to_string()
    } else {
        format!("Claude usage  ${:.2} today · ${:.0} this week", s.usage_today, s.usage_week)
    };
    let usage_img = Image::new_owned(spark::draw(&s.usage_series, None, spark::BLUE), spark::W, spark::H);
    let usage_row = IconMenuItem::with_id(app, "usage", usage_text, true, Some(usage_img), None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open LFG", true, None::<&str>)?;
    let overview = MenuItem::with_id(app, "overview", "Overview", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick Ask   ⌘⇧Space", true, None::<&str>)?;
    let new_ws = MenuItem::with_id(app, "new-workspace", "Open Repo in New Tab…", true, None::<&str>)?;
    let wake = MenuItem::with_id(
        app,
        "wake",
        if s.awake { "Keeping Mac Awake ✓" } else { "Keep Mac Awake for 1 Hour" },
        !s.awake,
        None::<&str>,
    )?;
    let sleep = MenuItem::with_id(app, "sleep", "Allow Sleep Now", s.awake, None::<&str>)?;
    let activity = MenuItem::with_id(app, "activity", "Open Activity Monitor", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit LFG", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &header, &needs, &sep()?, &memory, &usage_row, &sep()?,
            &open, &overview, &quick, &new_ws, &sep()?,
            &wake, &sleep, &activity, &sep()?,
            &quit,
        ],
    )
}

/// Update the menu, tooltip and the small count beside the icon. Called only when something changed.
pub fn refresh<R: Runtime>(app: &AppHandle<R>, s: &TrayStatus) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let tooltip = format!(
        "LFG · {} active · {} need{} you · memory {}",
        s.active,
        s.needs_you,
        if s.needs_you == 1 { "s" } else { "" },
        s.memory_level
    );
    let _ = tray.set_tooltip(Some(&tooltip));
    // A quick glance without opening the menu: how many things wait on you, or a memory warning.
    let title = if s.needs_you > 0 {
        Some(format!("{}", s.needs_you))
    } else if s.memory_level == "critical" {
        Some("!".to_string())
    } else {
        None
    };
    let _ = tray.set_title(title.as_deref());
    if let Ok(menu) = build_menu(app, s) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn open_page<R: Runtime>(app: &AppHandle<R>, page: &str) {
    show_window(app);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.location.hash = '#{page}'"));
    }
}

pub fn show_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = w.emit("lfg-tray-open", ());
    }
}

pub fn quick_ask<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval("window.dispatchEvent(new CustomEvent('lfg-quick-ask'))");
    }
}

/// Copy the engine's address, release the lock, and call it off the main thread so the menu never stalls.
fn engine_post_async<R: Runtime>(app: &AppHandle<R>, path: &'static str, body: &'static str) {
    let target = {
        let engine = app.state::<Mutex<Engine>>();
        let guard = engine.lock();
        guard.ok().map(|e| (e.info.port, e.token.clone()))
    };
    if let Some((port, token)) = target {
        std::thread::spawn(move || {
            let _ = crate::engine::post(port, &token, path, body);
        });
    }
}
