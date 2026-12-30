mod dialogs;
mod edition;
mod engine;
mod notifications;
mod spark;
mod quick;
mod spaces;
mod tray;
mod workspaces;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use serde_json::Value;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{
    webview::WebviewWindowBuilder,
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

use engine::Engine;

pub(crate) static QUITTING: AtomicBool = AtomicBool::new(false);
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            retry_engine,
            restart_app,
            reveal_engine_log,
            quit_app,
            open_workspace,
            switch_edition,
            close_workspace,
            show_welcome,
            list_workspaces,
            next_workspace_tab,
            previous_workspace_tab,
            quick::quick_hide,
            quick::quick_resize,
            quick::quick_open
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = APP_HANDLE.set(handle.clone());
            register_notifications(&handle);
            match Engine::start() {
                Ok(engine) => {
                    let info = engine.info.clone();
                    let token = engine.token.clone();
                    handle.manage(Mutex::new(engine));
                    create_main(&handle, &info, &token)?;
                    install_menu(&handle)?;
                    tray::setup(&handle)?;
                    refresh_edition_menu(&handle);
                    register_shortcuts(&handle)?;
                    start_status_thread(handle.clone());
                }
                Err(e) => {
                    eprintln!("{e}");
                    create_recovery(&handle, &e)?;
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building LFG Desktop");

    app.run(|app, event| match event {
        RunEvent::ExitRequested { .. } => {
            QUITTING.store(true, Ordering::SeqCst);
            if let Some(engine) = app.try_state::<Mutex<Engine>>() {
                if let Ok(mut engine) = engine.lock() {
                    engine.stop();
                }
            }
        }
        RunEvent::WindowEvent { label, event, .. } => {
            if label == "main" {
                if let WindowEvent::Focused(false) = event {
                    // left LFG: the window goes back to its own Space and can be made full screen again
                    if let Some(w) = app.get_webview_window("main") {
                        spaces::leave_current_space(&w);
                    }
                }
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if !QUITTING.load(Ordering::SeqCst) && CLOSE_TO_TRAY.load(Ordering::SeqCst) {
                        api.prevent_close();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    }
                }
            } else if label.starts_with("ws-") {
                // Let a workspace tab close normally; forget it once it is really gone.
                if let WindowEvent::Destroyed = event {
                    workspaces::forget_label(app, &label);
                }
            }
        }
        _ => {}
    });
}

/// LFG's keyboard shortcuts, in one place. Each is a native menu item (so it shows in the menu bar and works
/// from any LFG tab) whose action is sent to the focused tab as an `lfg-shortcut` event. Window actions
/// (new/close/switch tab) are handled natively.
const SHORTCUTS: &[(&str, &str, &str, &str)] = &[
    // (menu, id, label, accelerator)
    ("app", "settings", "Settings…", "CmdOrCtrl+,"),
    ("file", "new-session", "New Claude Session", "CmdOrCtrl+N"),
    ("file", "new-workspace", "Open Repo in New Tab…", "CmdOrCtrl+T"),
    ("file", "quick-ask", "Quick Ask (from anywhere: ⌘⇧Space)", ""),
    ("view", "palette", "Command Palette…", "CmdOrCtrl+K"),
    ("view", "refresh", "Refresh", "CmdOrCtrl+R"),
    ("view", "sidebar", "Toggle Sidebar", "CmdOrCtrl+\\"),
    ("view", "terminal", "Toggle Terminal", "CmdOrCtrl+`"),
    ("view", "edition", "Switch to LFG Lite", "CmdOrCtrl+Shift+E"),
    ("view", "shortcuts", "Keyboard Shortcuts", "CmdOrCtrl+/"),
    ("go", "back", "Back", "CmdOrCtrl+["),
    ("go", "forward", "Forward", "CmdOrCtrl+]"),
    ("go", "goto-1", "Sidebar Page 1", "CmdOrCtrl+1"),
    ("go", "goto-2", "Sidebar Page 2", "CmdOrCtrl+2"),
    ("go", "goto-3", "Sidebar Page 3", "CmdOrCtrl+3"),
    ("go", "goto-4", "Sidebar Page 4", "CmdOrCtrl+4"),
    ("go", "goto-5", "Sidebar Page 5", "CmdOrCtrl+5"),
    ("go", "goto-6", "Sidebar Page 6", "CmdOrCtrl+6"),
    ("go", "goto-7", "Sidebar Page 7", "CmdOrCtrl+7"),
    ("go", "goto-8", "Sidebar Page 8", "CmdOrCtrl+8"),
    ("go", "goto-9", "Sidebar Page 9", "CmdOrCtrl+9"),
    ("go", "overview", "Overview", "CmdOrCtrl+Shift+H"),
    ("go", "power", "Memory & Power", "CmdOrCtrl+Shift+M"),
];

fn install_menu(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, label: &str, accel: &str| {
        let b = MenuItemBuilder::with_id(format!("m-{id}"), label);
        let b = if accel.is_empty() { b } else { b.accelerator(accel) };
        b.build(app)
    };
    let group = |menu: &str| -> tauri::Result<Vec<tauri::menu::MenuItem<tauri::Wry>>> {
        SHORTCUTS
            .iter()
            .filter(|(m, ..)| *m == menu)
            .map(|(_, id, label, accel)| item(id, label, accel))
            .collect()
    };

    let mut app_menu = SubmenuBuilder::new(app, "LFG").about(None).separator();
    for it in group("app")? {
        app_menu = app_menu.item(&it);
    }
    let app_menu = app_menu
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let mut file_menu = SubmenuBuilder::new(app, "File");
    for it in group("file")? {
        file_menu = file_menu.item(&it);
    }
    let close_tab = item("close-tab", "Close Tab", "CmdOrCtrl+W")?;
    let file_menu = file_menu.separator().item(&close_tab).build()?;

    // Standard text editing: without this menu ⌘C/⌘V/⌘A/⌘Z do nothing in a macOS webview.
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let mut view_menu = SubmenuBuilder::new(app, "View");
    for it in group("view")? {
        view_menu = view_menu.item(&it);
    }
    let view_menu = view_menu.separator().fullscreen().build()?;

    let mut go_menu = SubmenuBuilder::new(app, "Go");
    for it in group("go")? {
        go_menu = go_menu.item(&it);
    }
    let go_menu = go_menu.build()?;

    let next_tab = item("next-tab", "Show Next Tab", "CmdOrCtrl+Shift+]")?;
    let prev_tab = item("prev-tab", "Show Previous Tab", "CmdOrCtrl+Shift+[")?;
    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .item(&next_tab)
        .item(&prev_tab)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &view_menu, &go_menu, &window_menu])
        .build()?;
    app.set_menu(menu)?;

    app.on_menu_event(|app, event| {
        let Some(id) = event.id().as_ref().strip_prefix("m-") else { return };
        match id {
            "next-tab" => workspaces::next_tab(app),
            "prev-tab" => workspaces::previous_tab(app),
            "close-tab" => {
                let w = focused_window(app);
                match w {
                    Some(w) if w.label().starts_with("ws-") => {
                        let _ = w.close();
                    }
                    _ => {
                        if let Some(main) = app.get_webview_window("main") {
                            let _ = main.hide();
                        }
                    }
                }
            }
            "quick-ask" => {
                tray::quick_ask(app);
            }
            "edition" => {
                edition::toggle(app);
                refresh_edition_menu(app);
            }
            action => send_shortcut(app, action),
        }
    });
    Ok(())
}

/// The View menu's edition item follows the current choice, so it always offers the other one.
pub fn refresh_edition_menu<R: tauri::Runtime>(app: &AppHandle<R>) {
    let label = if edition::stored(app) == edition::LUXE { "Switch to LFG Lite" } else { "Switch to LFG Luxe" };
    if let Some(item) = app.menu().and_then(|m| m.get("m-edition")) {
        let _ = item.as_menuitem().and_then(|i| i.set_text(label).ok());
    }
}
fn focused_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window("main"))
}

fn send_shortcut(app: &AppHandle, action: &str) {
    let Some(w) = focused_window(app) else { return };
    let _ = w.show();
    let _ = w.set_focus();
    let action = serde_json::to_string(action).unwrap_or_else(|_| "\"\"".into());
    let _ = w.eval(format!(
        "window.dispatchEvent(new CustomEvent('lfg-shortcut', {{ detail: {action} }}))"
    ));
}

fn register_notifications(app: &AppHandle) {
    let _ = app.notification().on_action(|action| {
        let Some(note) = action.notification() else { return };
        let extra = note.extra();
        let label = extra.get("label").and_then(|v| v.as_str()).unwrap_or("");
        let repo = extra.get("repo").and_then(|v| v.as_str()).unwrap_or("");
        let href = extra.get("href").and_then(|v| v.as_str()).unwrap_or("");
        let Some(app) = APP_HANDLE.get() else { return };
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        let payload = serde_json::json!({"label": label, "repo": repo, "href": if href.is_empty() { "#inbox" } else { href }});
        let _ = app.emit("lfg-notification-click", payload);
    });
}

fn create_main(app: &AppHandle, info: &engine::EngineInfo, token: &str) -> tauri::Result<()> {
    let url: tauri::Url = edition::launch_url(app, &info.base_url).parse().expect("valid local engine URL");
    let token_json = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".into());
    let init = format!(
        "window.__LFG_DESKTOP__ = true; window.__LFG_DESKTOP_TOKEN__ = {token_json}; \
         window.__LFG_DESKTOP_INFO__ = {}; {}",
        serde_json::to_string(info).unwrap_or_else(|_| "{}".into()),
        edition::sync_js(edition::stored(app))
    );
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title(&edition::title(app))
        .inner_size(1280.0, 860.0)
        .min_inner_size(900.0, 620.0)
        .initialization_script(&init)
        .tabbing_identifier(workspaces::TAB_GROUP)
        .transparent(true)
        .effects(glass_effects())
        .build()?;
    if let Some(w) = app.get_webview_window("main") {
        dialogs::install(&w);
    }
    Ok(())
}

/// The native macOS material behind the page: with Settings → Appearance → Material: Glass the page is
/// translucent and this shows through (the desktop's colours, softly blurred); with Solid the page covers it.
pub fn glass_effects() -> tauri::utils::config::WindowEffectsConfig {
    use tauri::window::{Effect, EffectState};
    tauri::utils::config::WindowEffectsConfig {
        effects: vec![Effect::UnderWindowBackground],
        state: Some(EffectState::FollowsWindowActiveState),
        radius: None,
        color: None,
        ..Default::default()
    }
}

fn create_recovery(app: &AppHandle, error: &str) -> tauri::Result<()> {
    let payload = serde_json::to_string(error).unwrap_or_else(|_| "\"\"".into());
    WebviewWindowBuilder::new(app, "recovery", WebviewUrl::App("recovery.html".into()))
        .title("LFG — Setup")
        .inner_size(720.0, 560.0)
        .initialization_script(&format!("window.__LFG_STARTUP_ERROR__ = {payload};"))
        .build()?;
    Ok(())
}

fn register_shortcuts(app: &AppHandle) -> tauri::Result<()> {
    let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
    let result = app
        .global_shortcut()
        .on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                tray::quick_ask(app);
            }
        });
    if let Err(e) = result {
        eprintln!("Global Quick Ask shortcut unavailable: {e}");
    }
    Ok(())
}

fn start_status_thread(app: AppHandle) {
    thread::spawn(move || {
        let mut last = tray::TrayStatus::default();
        let mut first = true;
        let mut last_needs_you = 0u64;
        loop {
            if QUITTING.load(Ordering::SeqCst) {
                break;
            }
            // Copy the address and release the lock before the HTTP call, so a tray click never waits on it.
            let target = {
                let engine = app.state::<Mutex<Engine>>();
                let guard = engine.lock();
                guard.ok().map(|e| (e.info.port, e.token.clone()))
            };
            let snapshot = target.and_then(|(port, token)| {
                engine::get(port, &token, "/api/desktop_status")
                    .ok()
                    .and_then(|body| serde_json::from_str::<Value>(&body).ok())
            });
            if let Some(d) = snapshot {
                let pref = |k: &str| d.get("preferences").and_then(|p| p.get(k)).and_then(|v| v.as_bool());
                if let Some(close) = pref("close_to_tray") {
                    CLOSE_TO_TRAY.store(close, Ordering::SeqCst);
                }
                let num = |k: &str| d.get(k).and_then(|v| v.as_u64()).unwrap_or(0);
                let mem = d.get("memory").cloned().unwrap_or(Value::Null);
                let floats = |v: Option<&Value>| -> Vec<f64> {
                    v.and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_f64()).collect()).unwrap_or_default()
                };
                let text = |v: &Value, k: &str, dflt: &str| {
                    v.get(k).and_then(|x| x.as_str()).unwrap_or(dflt).to_string()
                };
                let status = tray::TrayStatus {
                    active: num("active_sessions"),
                    live: num("live_sessions"),
                    needs_you: num("needs_you"),
                    memory_level: text(&mem, "level", "normal"),
                    memory_trend: text(&mem, "trend", "steady"),
                    memory_series: floats(mem.get("series")),
                    memory_used_gb: mem.get("used").and_then(|v| v.as_f64()).unwrap_or(0.0) / 1073741824.0,
                    memory_total_gb: mem.get("total").and_then(|v| v.as_f64()).unwrap_or(0.0) / 1073741824.0,
                    usage_series: floats(d.get("usage").and_then(|u| u.get("series"))),
                    usage_today: d.get("usage").and_then(|u| u.get("today")).and_then(|v| v.as_f64()).unwrap_or(0.0),
                    usage_week: d.get("usage").and_then(|u| u.get("week")).and_then(|v| v.as_f64()).unwrap_or(0.0),
                    limit_session_left: d.pointer("/limits/windows/five_hour/left").and_then(|v| v.as_f64()),
                    limit_week_left: d.pointer("/limits/windows/seven_day/left").and_then(|v| v.as_f64()),
                    limit_resets_at: d.pointer("/limits/windows/five_hour/resets_at").and_then(|v| v.as_f64()).unwrap_or(0.0),
                    awake: d
                        .get("power")
                        .and_then(|p| p.get("active"))
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    edition: d
                        .get("edition")
                        .and_then(|v| v.as_str())
                        .map(edition::normalize)
                        .unwrap_or(edition::LUXE)
                        .to_string(),
                };
                if first || status != last {
                    let edition_changed = status.edition != last.edition;
                    tray::refresh(&app, &status);
                    if edition_changed {
                        refresh_edition_menu(&app);
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.set_title(&edition::title(&app));
                        }
                    }
                    last = status.clone();
                    first = false;
                }
                // Desktop notifications only for what waits on the person, and memory alerts.
                if pref("notifications").unwrap_or(true) && status.needs_you > last_needs_you {
                    // Open the session that is waiting, not the overview.
                    match d.get("need").filter(|n| n.is_object()) {
                        Some(n) => {
                            let title = text(n, "headline", "A session needs you");
                            let detail = text(n, "detail", "");
                            let body = if status.needs_you > 1 {
                                format!("{detail}{}{} things wait for you", if detail.is_empty() { "" } else { " · " }, status.needs_you)
                            } else if detail.is_empty() {
                                "Click to open the session".to_string()
                            } else {
                                detail
                            };
                            notifications::notify(&app, &title, &body, "", &text(n, "repo", ""), &text(n, "href", "#sessions"));
                        }
                        None => notifications::needs_you(&app, status.needs_you),
                    }
                }
                last_needs_you = status.needs_you;
                if pref("memory_alerts").unwrap_or(true) {
                    if let Some(alert) = mem.get("alert").filter(|a| !a.is_null()) {
                        let title = text(alert, "title", "Memory pressure");
                        let body = text(alert, "body", "");
                        notifications::notify(&app, &title, &body, "", "", "#power");
                    }
                }
            }
            thread::sleep(Duration::from_secs(5));
        }
    });
}

/// Restart LFG Desktop after an update: a small detached helper waits for this process to end, then opens
/// the app again from the same place, which after an in-place update is the new version. Quitting runs the
/// normal shutdown (the engine stops cleanly), and the new app starts a fresh engine with the updated code.
#[tauri::command]
fn restart_app(app: AppHandle, path: Option<String>) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // Where the update was installed, when the page knows it; otherwise the bundle this process runs from
    // (.../LFG.app/Contents/MacOS/lfg-desktop -> .../LFG.app). A dev build (no bundle) reopens the binary itself.
    let installed = path
        .map(std::path::PathBuf::from)
        .filter(|p| p.extension().is_some_and(|e| e == "app") && p.join("Contents").join("Info.plist").is_file());
    let bundle = installed.or_else(|| {
        exe.ancestors()
            .find(|p| p.extension().is_some_and(|e| e == "app"))
            .map(|p| p.to_path_buf())
    });
    let target = bundle.clone().unwrap_or(exe.clone());
    let open = if bundle.is_some() {
        format!("/usr/bin/open -n {}", shell_quote(&target.to_string_lossy()))
    } else {
        format!("{} >/dev/null 2>&1 &", shell_quote(&target.to_string_lossy()))
    };
    // Wait up to ~8 s for this process to quit; if it is still there (a stuck shutdown), end it, so the new app
    // always opens. Each step goes to ~/.lfg/desktop/logs/restart.log.
    let log = dirs_log();
    let script = format!(
        "log={log}; echo \"$(date) restart: waiting for {pid}\" >> \"$log\"; \
         i=0; while kill -0 {pid} 2>/dev/null && [ $i -lt 40 ]; do sleep 0.2; i=$((i+1)); done; \
         if kill -0 {pid} 2>/dev/null; then echo \"$(date) restart: still running, ending it\" >> \"$log\"; \
           kill -TERM {pid} 2>/dev/null; sleep 2; kill -KILL {pid} 2>/dev/null; sleep 0.5; fi; \
         sleep 0.5; echo \"$(date) restart: opening {target}\" >> \"$log\"; {open} >> \"$log\" 2>&1",
        log = shell_quote(&log),
        pid = std::process::id(),
        target = target.to_string_lossy().replace(['"', '\\', '$', '`'], "_"),
    );
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.args(["-c", &script])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0); // outlives the app
    }
    cmd.spawn().map_err(|e| e.to_string())?;
    QUITTING.store(true, Ordering::SeqCst);
    // A normal quit stops the engine cleanly. If anything holds it up, leave anyway after a few seconds so the
    // helper's reopen isn't kept waiting (the engine notices its parent is gone and stops on its own).
    thread::spawn(|| {
        thread::sleep(Duration::from_secs(6));
        std::process::exit(0);
    });
    app.exit(0);
    Ok(())
}

fn dirs_log() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    let dir = std::path::Path::new(&home).join(".lfg").join("desktop").join("logs");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("restart.log").to_string_lossy().into_owned()
}

fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

#[tauri::command]
fn retry_engine(app: AppHandle) -> Result<(), String> {
    if app.try_state::<Mutex<Engine>>().is_some() {
        return Ok(());
    }
    match Engine::start() {
        Ok(engine) => {
            let info = engine.info.clone();
            let token = engine.token.clone();
            app.manage(Mutex::new(engine));
            create_main(&app, &info, &token).map_err(|e| e.to_string())?;
            install_menu(&app).map_err(|e| e.to_string())?;
            tray::setup(&app).map_err(|e| e.to_string())?;
            register_shortcuts(&app).map_err(|e| e.to_string())?;
            start_status_thread(app.clone());
            if let Some(w) = app.get_webview_window("recovery") {
                let _ = w.close();
            }
            Ok(())
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
fn reveal_engine_log(app: AppHandle) {
    if let Some(engine) = app.try_state::<Mutex<Engine>>() {
        if let Ok(engine) = engine.lock() {
            let _ = std::process::Command::new("/usr/bin/open")
                .arg("-R")
                .arg(&engine.info.log_path)
                .spawn();
            return;
        }
    }
    let home = std::env::var("LFG_HOME").unwrap_or_else(|_| {
        std::env::var("HOME")
            .map(|h| format!("{h}/.lfg"))
            .unwrap_or_default()
    });
    let _ = std::process::Command::new("/usr/bin/open")
        .arg("-R")
        .arg(format!("{home}/desktop/logs/engine.log"))
        .spawn();
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
fn open_workspace(app: AppHandle, repo: String, branch: String, path: Option<String>) -> Result<Value, String> {
    workspaces::open(&app, &repo, &branch, path.as_deref().unwrap_or(""))
}

/// Switch every window (main and repo tabs) to an edition and remember it, so new tabs open in it too.
#[tauri::command]
fn switch_edition(app: AppHandle, edition: String) -> String {
    let e = edition::switch(&app, &edition);
    refresh_edition_menu(&app);
    e.to_string()
}

#[tauri::command]
fn close_workspace(app: AppHandle, label: String) -> Result<(), String> {
    workspaces::close(&app, &label)
}

#[tauri::command]
fn list_workspaces() -> Value {
    workspaces::list_json()
}

#[tauri::command]
fn show_welcome(app: AppHandle) -> Result<Value, String> {
    workspaces::open_welcome(&app)
}

#[tauri::command]
fn next_workspace_tab(app: AppHandle) {
    workspaces::next_tab(&app);
}

#[tauri::command]
fn previous_workspace_tab(app: AppHandle) {
    workspaces::previous_tab(&app);
}