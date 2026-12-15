//! Quick Ask: a small floating box at the bottom centre of the screen, over any app, full-screen ones included
//! (like Spotlight). It is its own little window on the engine's `/quick` page: pick a project, type, and the
//! question starts a new LFG session, which the main window then opens. Esc or clicking elsewhere hides it.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::engine::Engine;

const LABEL: &str = "quick";
const WIDTH: f64 = 660.0;
const HEIGHT: f64 = 104.0;
/// Distance from the bottom of the screen (above the Dock on most setups).
const BOTTOM: f64 = 120.0;

pub fn show<R: Runtime>(app: &AppHandle<R>) {
    // The shortcut again while it's up puts it away.
    if let Some(w) = app.get_webview_window(LABEL) {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            let _ = w.hide();
            accessory(app, false);
            return;
        }
    }
    let w = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None => match build(app) {
            Ok(w) => w,
            Err(e) => {
                eprintln!("lfg: quick ask window: {e}");
                return;
            }
        },
    };
    place(app, &w, HEIGHT);
    float_everywhere(&w);
    // A regular app that activates is taken to the Space of its main window, away from a full-screen app.
    // While the box is up LFG runs as an accessory app (like Spotlight), so it opens on the Space you're on.
    accessory(app, true);
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("lfg-quick-show", ());
}

fn build<R: Runtime>(app: &AppHandle<R>) -> Result<WebviewWindow<R>, String> {
    let (info, token) = {
        let engine = app.state::<Mutex<Engine>>();
        let guard = engine.lock().map_err(|_| "engine lock failed".to_string())?;
        (guard.info.clone(), guard.token.clone())
    };
    let base: tauri::Url = info.base_url.parse().map_err(|_| "bad engine URL".to_string())?;
    let url = base.join("quick").map_err(|_| "bad engine URL".to_string())?;
    let token_json = serde_json::to_string(&token).unwrap_or_else(|_| "\"\"".into());
    let init = format!("window.__LFG_DESKTOP__ = true; window.__LFG_DESKTOP_TOKEN__ = {token_json}; window.__LFG_QUICK__ = true;");
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Quick Ask")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .visible(false)
        .initialization_script(&init)
        .build()
        .map_err(|e| e.to_string())?;
    float_everywhere(&w); // before the first show, so it never opens on another Space
    let w2 = w.clone();
    let app2 = app.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(false) = e {
            let _ = w2.hide();
            accessory(&app2, false);
        }
    });
    Ok(w)
}

/// macOS: switch between an accessory app (no Dock icon, never pulls you to another Space) and a regular one.
fn accessory<R: Runtime>(app: &AppHandle<R>, on: bool) {
    #[cfg(target_os = "macos")]
    {
        let policy = if on { tauri::ActivationPolicy::Accessory } else { tauri::ActivationPolicy::Regular };
        let _ = app.set_activation_policy(policy);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, on);
}

/// Bottom centre of the screen the pointer is on.
fn place<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>, height: f64) {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let scale = m.scale_factor();
    let (pos, size) = (m.position(), m.size());
    let x = pos.x as f64 + (size.width as f64 - WIDTH * scale) / 2.0;
    let y = pos.y as f64 + size.height as f64 - (height + BOTTOM) * scale;
    let _ = w.set_size(tauri::LogicalSize::new(WIDTH, height));
    let _ = w.set_position(tauri::PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

/// macOS: on every Space and over full-screen apps, above normal windows.
fn float_everywhere<R: Runtime>(w: &WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    {
        use objc2::rc::Retained;
        use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            let Ok(ptr) = w2.ns_window() else { return };
            let Some(win) = (unsafe { Retained::retain(ptr as *mut NSWindow) }) else { return };
            win.setCollectionBehavior(NSWindowCollectionBehavior(
                NSWindowCollectionBehavior::CanJoinAllSpaces.0
                    | NSWindowCollectionBehavior::FullScreenAuxiliary.0
                    | NSWindowCollectionBehavior::Stationary.0
                    | NSWindowCollectionBehavior::IgnoresCycle.0,
            ));
            win.setLevel(25); // NSStatusWindowLevel: over full-screen apps, like Spotlight
        });
        let _ = w.set_visible_on_all_workspaces(true);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = w;
}

#[tauri::command]
pub fn quick_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
    accessory(&app, false);
}

/// The box grows with the question; keep its bottom edge where it was.
#[tauri::command]
pub fn quick_resize(app: AppHandle, height: f64) {
    if let Some(w) = app.get_webview_window(LABEL) {
        place(&app, &w, height.clamp(80.0, 260.0));
    }
}

/// The session started: hide the box and open it in the main window.
#[tauri::command]
pub fn quick_open(app: AppHandle, repo: String, href: String) {
    quick_hide(app.clone());
    if !href.starts_with("#sessions/") {
        return;
    }
    crate::tray::show_window(&app);
    let _ = app.emit("lfg-notification-click", serde_json::json!({"label": "", "repo": repo, "href": href}));
}
