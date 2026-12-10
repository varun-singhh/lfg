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

/// The menu's live rows, kept so they can be updated in place. Replacing the whole menu every few seconds
/// would close it under the pointer.
pub struct TrayRows<R: Runtime> {
    header: MenuItem<R>,
    needs: MenuItem<R>,
    memory: IconMenuItem<R>,
    usage: IconMenuItem<R>,
    wake: MenuItem<R>,
    sleep: MenuItem<R>,
    last: Mutex<Option<TrayStatus>>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let (menu, rows) = build_menu(app, &TrayStatus::default())?;
    app.manage(rows);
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

struct Labels {
    header: String,
    needs: String,
    memory: String,
    usage: String,
    wake: &'static str,
    mem_img: Image<'static>,
    usage_img: Image<'static>,
}

fn labels(s: &TrayStatus) -> Labels {
    let plural = |n: u64, word: &str| format!("{n} {word}{}", if n == 1 { "" } else { "s" });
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
    Labels {
        header: format!("LFG · {} · {}", plural(s.active, "active session"), plural(s.live, "live")),
        needs: if s.needs_you == 0 {
            "Nothing needs you".to_string()
        } else {
            format!("● {} need{} you", s.needs_you, if s.needs_you == 1 { "s" } else { "" })
        },
        memory: if s.memory_total_gb > 0.0 {
            format!("Memory  {:.1} of {:.0} GB · {level}{trend}", s.memory_used_gb, s.memory_total_gb)
        } else {
            format!("Memory  {level}{trend}")
        },
        usage: if s.usage_series.is_empty() {
            "Claude usage  adding up…".to_string()
        } else {
            format!("Claude usage  ${:.2} today · ${:.0} this week", s.usage_today, s.usage_week)
        },
        wake: if s.awake { "Keeping Mac Awake ✓" } else { "Keep Mac Awake for 1 Hour" },
        mem_img: Image::new_owned(spark::draw(&s.memory_series, Some(1.0), mem_color), spark::W, spark::H),
        usage_img: Image::new_owned(spark::draw(&s.usage_series, None, spark::BLUE), spark::W, spark::H),
    }
}

fn build_menu(app: &AppHandle, s: &TrayStatus) -> tauri::Result<(Menu<tauri::Wry>, TrayRows<tauri::Wry>)> {
    let l = labels(s);
    let header = MenuItem::with_id(app, "status", &l.header, false, None::<&str>)?;
    let needs = MenuItem::with_id(app, "needs", &l.needs, true, None::<&str>)?;
    let memory = IconMenuItem::with_id(app, "memory", &l.memory, true, Some(l.mem_img), None::<&str>)?;
    let usage = IconMenuItem::with_id(app, "usage", &l.usage, true, Some(l.usage_img), None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open LFG", true, None::<&str>)?;
    let overview = MenuItem::with_id(app, "overview", "Overview", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick Ask   ⌘⇧Space", true, None::<&str>)?;
    let new_ws = MenuItem::with_id(app, "new-workspace", "Open Repo in New Tab…", true, None::<&str>)?;
    let wake = MenuItem::with_id(app, "wake", l.wake, !s.awake, None::<&str>)?;
    let sleep = MenuItem::with_id(app, "sleep", "Allow Sleep Now", s.awake, None::<&str>)?;
    let activity = MenuItem::with_id(app, "activity", "Open Activity Monitor", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit LFG", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &header, &needs, &sep()?, &memory, &usage, &sep()?,
            &open, &overview, &quick, &new_ws, &sep()?,
            &wake, &sleep, &activity, &sep()?,
            &quit,
        ],
    )?;
    let rows = TrayRows { header, needs, memory, usage, wake, sleep, last: Mutex::new(None) };
    Ok((menu, rows))
}

/// Update the rows, tooltip and the small count beside the icon, in place. Called only when something changed.
pub fn refresh(app: &AppHandle, s: &TrayStatus) {
    let Some(rows) = app.try_state::<TrayRows<tauri::Wry>>() else { return };
    {
        let mut last = rows.last.lock().unwrap_or_else(|e| e.into_inner());
        if last.as_ref() == Some(s) {
            return;
        }
        *last = Some(s.clone());
    }
    let l = labels(s);
    let _ = rows.header.set_text(&l.header);
    let _ = rows.needs.set_text(&l.needs);
    let _ = rows.memory.set_text(&l.memory);
    let _ = rows.memory.set_icon(Some(l.mem_img));
    let _ = rows.usage.set_text(&l.usage);
    let _ = rows.usage.set_icon(Some(l.usage_img));
    let _ = rows.wake.set_text(l.wake);
    let _ = rows.wake.set_enabled(!s.awake);
    let _ = rows.sleep.set_enabled(s.awake);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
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
    }
}

fn open_page<R: Runtime>(app: &AppHandle<R>, page: &str) {
    show_window(app);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.location.hash = '#{page}'"));
    }
}

/// Bring LFG in front of whatever you're looking at, including another app's full-screen Space. A normal
/// window lives on its own desktop Space and macOS won't draw it over a full-screen app, so for this one showing
/// it may join the current Space; it goes back to normal (and can be made full screen itself) once you leave it.
pub fn show_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        crate::spaces::join_current_space(&w);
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
