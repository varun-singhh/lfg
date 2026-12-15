//! The menu-bar item. Like Wi-Fi or AirDrop: one click shows what matters now and the few actions worth
//! taking from anywhere. The engine is never called while a lock is held on the main thread.

use std::cell::RefCell;
use std::sync::Mutex;

use muda::{ContextMenu, IconMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::{image::Image, tray::TrayIconBuilder, AppHandle, Emitter, Manager, Runtime};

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
    /// Plan limits Claude Code last reported: percent left in the five-hour session window and the week.
    pub limit_session_left: Option<f64>,
    pub limit_week_left: Option<f64>,
    /// When the session window resets (Unix seconds; 0 when unknown).
    pub limit_resets_at: f64,
    pub awake: bool,
    /// Luxe or Lite, from the engine's `desktop_status`.
    pub edition: String,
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
            limit_session_left: None,
            limit_week_left: None,
            limit_resets_at: 0.0,
            awake: false,
            edition: crate::edition::LUXE.into(),
        }
    }
}

/// The menu and its live rows. AppKit objects: they live on the main thread and are updated there in place.
struct Rows {
    _menu: Menu,
    header: MenuItem,
    needs: MenuItem,
    memory: IconMenuItem,
    usage: IconMenuItem,
    wake: MenuItem,
    sleep: MenuItem,
    edition: MenuItem,
}

thread_local! {
    static ROWS: RefCell<Option<Rows>> = const { RefCell::new(None) };
}
static LAST: Mutex<Option<TrayStatus>> = Mutex::new(None);

/// The menu-bar item. The menu is handed to macOS itself (NSStatusItem.menu), the way native menu-bar apps do,
/// so it opens on any Space, over full-screen apps too, without activating LFG first.
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let s = TrayStatus::default();
    let l = labels(&s);
    let item = |id: &str, text: &str, enabled: bool| MenuItem::with_id(id, text, enabled, None);
    let header = item("status", &l.header, false);
    let needs = item("needs", &l.needs, true);
    let memory = IconMenuItem::with_id("memory", &l.memory, true, Some(l.mem_icon()), None);
    let usage = IconMenuItem::with_id("usage", &l.usage, true, Some(l.usage_icon()), None);
    let wake = item("wake", l.wake, !s.awake);
    let sleep = item("sleep", "Allow Sleep Now", s.awake);
    let edition = item("edition", &l.edition, true);
    let menu = Menu::new();
    let sep = PredefinedMenuItem::separator;
    menu.append_items(&[
        &header, &needs, &sep(), &memory, &usage, &sep(),
        &item("check-limits", "Check Limits Now", true), &sep(),
        &item("open", "Open LFG", true),
        &item("quick", "Quick Ask   ⌘⇧Space", true), &item("new-workspace", "Open Repo in New Tab…", true), &sep(),
        &edition, &sep(),
        &wake, &sleep, &item("activity", "Open Activity Monitor", true), &sep(),
        &item("quit", "Quit LFG", true),
    ]).map_err(|e| tauri::Error::Anyhow(e.into()))?;
    let ns_menu = menu.ns_menu() as usize;
    ROWS.with(|r| *r.borrow_mut() = Some(Rows { _menu: menu, header, needs, memory, usage, wake, sleep, edition }));

    let icon = Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon) // monochrome: macOS tints it for light and dark menu bars
        .tooltip("LFG")
        .build(app)?;
    #[cfg(target_os = "macos")]
    let _ = tray.with_inner_tray_icon(move |t| attach_native_menu(t.ns_status_item(), ns_menu));
    // The tray's items are muda items, so their clicks arrive as app menu events.
    app.on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
    Ok(())
}

#[cfg(target_os = "macos")]
fn attach_native_menu(item: Option<objc2::rc::Retained<objc2_app_kit::NSStatusItem>>, ns_menu: usize) {
    use objc2::rc::Retained;
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSMenu;
    let (Some(item), Some(mtm)) = (item, MainThreadMarker::new()) else { return };
    let Some(menu) = (unsafe { Retained::retain(ns_menu as *mut NSMenu) }) else { return };
    item.setMenu(Some(&menu));
    // tray-icon lays its own click view over the button; hide it so AppKit opens the menu natively.
    if let Some(button) = item.button(mtm) {
        for v in button.subviews().iter() {
            if v.class().name().to_bytes() == b"TaoTrayTarget" {
                v.setHidden(true);
            }
        }
    }
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        "open" => open_page(app, "sessions"),
        "needs" => open_page(app, "inbox"),
        "memory" => open_page(app, "power"),
        "usage" => open_page(app, "usage"),
        "check-limits" => engine_post_async(app, "/api/save/desktop_check_limits", "{}"),
        "quick" => quick_ask(app),
        "new-workspace" => {
            show_window(app);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.eval("window.dispatchEvent(new CustomEvent('lfg-open-workspace'))");
            }
        }
        "edition" => {
            crate::edition::toggle(app);
            crate::refresh_edition_menu(app);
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
    edition: &'static str,
    mem_rgba: Vec<u8>,
    usage_rgba: Vec<u8>,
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
        usage: match s.limit_session_left {
            None => "Session limit  not known yet · Check Limits Now".to_string(),
            Some(left) => {
                let resets = s.limit_resets_at - now_secs();
                let when = if resets <= 0.0 {
                    String::new()
                } else if resets < 3600.0 {
                    format!(" · resets in {}m", (resets / 60.0).ceil())
                } else {
                    format!(" · resets in {}h {}m", (resets / 3600.0).floor(), ((resets % 3600.0) / 60.0).floor())
                };
                let week = s.limit_week_left.map(|w| format!(" · week {w:.0}% left")).unwrap_or_default();
                format!("Session limit  {left:.0}% left{when}{week}")
            }
        },
        wake: if s.awake { "Keeping Mac Awake ✓" } else { "Keep Mac Awake for 1 Hour" },
        edition: if s.edition == crate::edition::LUXE { "Switch to LFG Lite" } else { "Switch to LFG Luxe" },
        mem_rgba: spark::draw(&s.memory_series, Some(1.0), mem_color),
        usage_rgba: spark::meter(
            s.limit_session_left.map(|l| l / 100.0),
            match s.limit_session_left {
                Some(l) if l < 10.0 => spark::RED,
                Some(l) if l < 30.0 => spark::AMBER,
                _ => spark::BLUE,
            },
        ),
    }
}

impl Labels {
    fn mem_icon(&self) -> muda::Icon {
        muda::Icon::from_rgba(self.mem_rgba.clone(), spark::W, spark::H).expect("sparkline size")
    }
    fn usage_icon(&self) -> muda::Icon {
        muda::Icon::from_rgba(self.usage_rgba.clone(), spark::W, spark::H).expect("sparkline size")
    }
}

/// Update the rows (on the main thread, in place), the tooltip and the small count beside the icon.
pub fn refresh(app: &AppHandle, s: &TrayStatus) {
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if last.as_ref() == Some(s) {
            return;
        }
        *last = Some(s.clone());
    }
    let st = s.clone();
    let _ = app.run_on_main_thread(move || {
        let l = labels(&st);
        ROWS.with(|r| {
            if let Some(r) = r.borrow().as_ref() {
                r.header.set_text(&l.header);
                r.needs.set_text(&l.needs);
                r.memory.set_text(&l.memory);
                r.memory.set_icon(Some(l.mem_icon()));
                r.usage.set_text(&l.usage);
                r.usage.set_icon(Some(l.usage_icon()));
                r.wake.set_text(l.wake);
                r.wake.set_enabled(!st.awake);
                r.sleep.set_enabled(st.awake);
                r.edition.set_text(l.edition);
            }
        });
    });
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

fn now_secs() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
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
    crate::quick::show(app);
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
