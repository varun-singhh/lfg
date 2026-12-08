//! macOS notifications for LFG. Desktop notifications are deliberately rare: only items that are waiting on the
//! user (a question, plan approval or permission). Everything else lives in the app's bell.

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_notification::{NotificationExt, PermissionState};

pub fn needs_you<R: Runtime>(app: &AppHandle<R>, count: u64) {
    let title = "LFG needs you";
    let body = format!(
        "{count} item{} waiting for you",
        if count == 1 { "" } else { "s" }
    );
    notify(app, title, &body, "", "", "#inbox");
}

pub fn notify<R: Runtime>(app: &AppHandle<R>, title: &str, body: &str, label: &str, repo: &str, href: &str) {
    if app.notification().permission_state().ok() != Some(PermissionState::Granted) {
        let _ = app.notification().request_permission();
        return;
    }
    let _ = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .sound("default")
        .extra("label", label)
        .extra("repo", repo)
        .extra("href", href)
        .show();
}

#[allow(dead_code)]
fn _focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}