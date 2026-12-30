//! Repo workspaces: one native macOS window per repo, all joined into one tab group. The branch is picked
//! inside each tab, like anywhere else in LFG.
//!
//! The shell owns windows. The Python engine only tells us which repo/branch/folder a workspace is. Opening a
//! workspace never changes git state.

use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::engine::{self, Engine};

pub const TAB_GROUP: &str = "lfg-workspaces";

#[derive(Clone, Debug)]
struct Workspace {
    label: String,
    repo: String,
    repo_name: String,
    branch: String,
    root: String,
}

static OPEN: Mutex<Option<HashMap<String, Workspace>>> = Mutex::new(None);

fn registry() -> std::sync::MutexGuard<'static, Option<HashMap<String, Workspace>>> {
    let mut guard = OPEN.lock().unwrap_or_else(|e| e.into_inner());
    if guard.is_none() {
        *guard = Some(HashMap::new());
    }
    guard
}

fn slug(value: &str) -> String {
    let mut out = String::new();
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_matches('-').chars().take(48).collect()
}

fn label_for(repo: &str) -> String {
    format!("ws-{}", slug(repo))
}

fn engine_call<R: Runtime>(app: &AppHandle<R>, path: &str, body: &Value) -> Result<Value, String> {
    let engine = app.state::<Mutex<Engine>>();
    let guard = engine.lock().map_err(|_| "engine lock failed".to_string())?;
    let raw = engine::post(guard.info.port, &guard.token, path, &body.to_string())?;
    serde_json::from_str(&raw).map_err(|e| format!("bad engine response: {e}"))
}

pub fn open<R: Runtime>(app: &AppHandle<R>, repo: &str, branch: &str, path: &str) -> Result<Value, String> {
    // An empty repo is the "new tab" button: it opens the welcome page, never a fake project.
    if repo.trim().is_empty() {
        return open_welcome(app);
    }
    let info = engine_call(
        app,
        "/api/save/desktop_open_workspace",
        &json!({"repo": repo, "branch": branch, "path": path}),
    )?;
    if info.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(info
            .get("why")
            .and_then(|v| v.as_str())
            .unwrap_or("could not open that workspace")
            .to_string());
    }
    let repo = info.get("repo").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let repo_name = info
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&repo)
        .to_string();
    let branch = info
        .get("branch")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let root = info.get("root").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let label = label_for(&repo);

    if let Some(existing) = app.get_webview_window(&label) {
        focus(&existing)?;
        return Ok(json!({"ok": true, "label": label, "existing": true}));
    }

    let (info, token) = {
        let engine = app.state::<Mutex<Engine>>();
        let guard = engine.lock().map_err(|_| "engine lock failed".to_string())?;
        (guard.info.clone(), guard.token.clone())
    };
    // Open the tab straight in the edition in use (Luxe at /luxe, Lite at /?lite), never via a redirect
    let edition = crate::edition::stored(app);
    let start = crate::edition::url_for(&info.base_url, edition);
    let mut url: tauri::Url = start.parse().map_err(|_| "bad engine URL".to_string())?;
    url.query_pairs_mut()
        .append_pair("repo", &repo)
        .append_pair("branch", &branch)
        .append_pair("workspace", &label);
    let token_json = serde_json::to_string(&token).unwrap_or_else(|_| "\"\"".into());
    let init = format!(
        "window.__LFG_DESKTOP__ = true; window.__LFG_DESKTOP_TOKEN__ = {token_json}; \
         window.__LFG_DESKTOP_WORKSPACE__ = {}; {}",
        serde_json::to_string(&json!({"repo": repo, "branch": branch, "label": label, "root": root}))
            .unwrap_or_else(|_| "{}".into()),
        crate::edition::sync_js(edition)
    );
    let title = repo_name.clone();
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .title(&title)
        .inner_size(1280.0, 860.0)
        .min_inner_size(900.0, 620.0)
        .initialization_script(&init)
        .tabbing_identifier(TAB_GROUP)
        .transparent(true)
        .effects(crate::glass_effects())
        .build()
        .map_err(|e| e.to_string())?;
    crate::dialogs::install(&window);
    merge_into_main(app, &window)?;
    registry().as_mut().unwrap().insert(
        label.clone(),
        Workspace {
            label: label.clone(),
            repo: repo.clone(),
            repo_name: repo_name.clone(),
            branch: branch.clone(),
            root: root.clone(),
        },
    );
    let _ = app.emit("lfg-workspaces-changed", list_json());
    Ok(json!({"ok": true, "label": label, "existing": false}))
}

/// The welcome page is the main window, which is always the first tab. Opening "new tab" shows it; it is
/// also the page a fresh app starts on when no project tab is open.
pub fn open_welcome<R: Runtime>(app: &AppHandle<R>) -> Result<Value, String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = main.eval("window.dispatchEvent(new CustomEvent('lfg-welcome'))");
    }
    Ok(json!({"ok": true, "label": "main", "welcome": true}))
}

#[cfg(target_os = "macos")]
fn merge_into_main<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) -> Result<(), String> {
    use objc2::rc::Retained;
    use objc2_app_kit::{NSWindow, NSWindowOrderingMode, NSWindowTabbingMode};

    let Some(main) = app.get_webview_window("main") else {
        return Ok(());
    };
    // A hidden main window (closed to the tray) can't host tabs: bring it back first.
    let _ = main.show();
    let _ = main.unminimize();
    let main_ptr = main.ns_window().map_err(|e| e.to_string())? as *mut NSWindow;
    let win_ptr = window.ns_window().map_err(|e| e.to_string())? as *mut NSWindow;
    unsafe {
        let main_win: Retained<NSWindow> = Retained::retain(main_ptr).ok_or("no main NSWindow")?;
        let new_win: Retained<NSWindow> = Retained::retain(win_ptr).ok_or("no workspace NSWindow")?;
        main_win.setTabbingMode(NSWindowTabbingMode::Preferred);
        new_win.setTabbingMode(NSWindowTabbingMode::Preferred);
        // New tabs go at the end of the tab bar, after the last open tab, not right after the main window.
        let last = main_win.tabbedWindows().and_then(|tabs| tabs.lastObject()).unwrap_or(main_win.clone());
        last.addTabbedWindow_ordered(&new_win, NSWindowOrderingMode::Above);
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn merge_into_main<R: Runtime>(_app: &AppHandle<R>, _window: &WebviewWindow<R>) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "macos")]
fn focus<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
    use objc2::rc::Retained;
    use objc2_app_kit::NSWindow;

    let ptr = window.ns_window().map_err(|e| e.to_string())? as *mut NSWindow;
    unsafe {
        let ns: Retained<NSWindow> = Retained::retain(ptr).ok_or("no NSWindow")?;
        ns.makeKeyAndOrderFront(None);
    }
    let _ = window.unminimize();
    let _ = window.set_focus();
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn focus<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    Ok(())
}

pub fn list() -> Vec<Value> {
    let mut out = Vec::new();
    if let Some(map) = registry().as_ref() {
        for ws in map.values() {
            out.push(json!({
                "label": ws.label,
                "repo": ws.repo,
                "repo_name": ws.repo_name,
                "branch": ws.branch,
                "root": ws.root,
            }));
        }
    }
    out.sort_by_key(|v| v.get("repo_name").and_then(|b| b.as_str()).unwrap_or("").to_string());
    out
}

pub fn list_json() -> Value {
    json!(list())
}

pub fn close<R: Runtime>(app: &AppHandle<R>, label: &str) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
    forget_label(app, label);
    // The welcome page is the main window: closing it with project tabs still open leaves them alone;
    // closing it with none is a real quit (the app has nothing to show).
    if label == "main" && list().is_empty() && !crate::QUITTING.load(std::sync::atomic::Ordering::SeqCst) {
        app.exit(0);
    }
    Ok(())
}

pub fn forget_label<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(map) = registry().as_mut() {
        map.remove(label);
    }
    let _ = app.emit("lfg-workspaces-changed", list_json());
}

#[allow(dead_code)]
pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg(target_os = "macos")]
pub fn next_tab<R: Runtime>(app: &AppHandle<R>) {
    use objc2::rc::Retained;
    use objc2_app_kit::NSWindow;
    if let Some(w) = app.get_webview_window("main") {
        if let Ok(ptr) = w.ns_window() {
            unsafe {
                if let Some(ns) = Retained::<NSWindow>::retain(ptr as *mut NSWindow) {
                    ns.selectNextTab(None);
                }
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn next_tab<R: Runtime>(_app: &AppHandle<R>) {}

#[cfg(target_os = "macos")]
pub fn previous_tab<R: Runtime>(app: &AppHandle<R>) {
    use objc2::rc::Retained;
    use objc2_app_kit::NSWindow;
    if let Some(w) = app.get_webview_window("main") {
        if let Ok(ptr) = w.ns_window() {
            unsafe {
                if let Some(ns) = Retained::<NSWindow>::retain(ptr as *mut NSWindow) {
                    ns.selectPreviousTab(None);
                }
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn previous_tab<R: Runtime>(_app: &AppHandle<R>) {}