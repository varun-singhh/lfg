//! Which edition LFG Desktop opens in: **Luxe** (the editor-centred workspace, the default) or **Lite**
//! (the classic dashboard). The choice is LFG's own setting (`desktop/preferences.json`, key `edition`),
//! shared with the browser banner, and it is remembered in the webview too so the same person sees the
//! edition they picked wherever they open LFG.
//!
//! The shell owns the window; the engine owns the preference. Switching never restarts the engine or loses
//! sessions/terminals: it only navigates the window to the other edition's URL.

use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

use crate::engine::{self, Engine};

pub const LUXE: &str = "luxe";
pub const LITE: &str = "lite";

pub fn normalize(v: &str) -> &'static str {
    if v == LUXE { LUXE } else { LITE }
}

/// The edition the engine has stored (Luxe when it has never been set).
pub fn stored<R: Runtime>(app: &AppHandle<R>) -> &'static str {
    let target = {
        let engine = app.state::<std::sync::Mutex<Engine>>();
        let guard = engine.lock();
        guard.ok().map(|e| (e.info.port, e.token.clone()))
    };
    target
        .and_then(|(port, token)| engine::get(port, &token, "/api/desktop_status").ok())
        .and_then(|body| serde_json::from_str::<Value>(&body).ok())
        .and_then(|d| d.get("edition").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .map(|s| normalize(&s))
        .unwrap_or(LUXE)
}

/// Persist the choice in the engine. Returns false when the engine couldn't be reached.
pub fn save<R: Runtime>(app: &AppHandle<R>, edition: &str) -> bool {
    let edition = normalize(edition);
    let target = {
        let engine = app.state::<std::sync::Mutex<Engine>>();
        let guard = engine.lock();
        guard.ok().map(|e| (e.info.port, e.token.clone()))
    };
    let Some((port, token)) = target else { return false };
    let body = format!(r#"{{"values":{{"edition":"{edition}"}}}}"#);
    engine::post(port, &token, "/api/save/desktop_preferences", &body).is_ok()
}

/// The URL a window loads for an edition. Luxe is the app; Lite keeps its own root, with `?lite` so the
/// webview's remembered choice can never bounce it back.
pub fn url_for(base: &str, edition: &str) -> String {
    let base = base.trim_end_matches('/');
    if normalize(edition) == LUXE { format!("{base}/luxe") } else { format!("{base}/?lite") }
}

/// Where the app opens: Luxe, unless the person chose Lite.
pub fn launch_url<R: Runtime>(app: &AppHandle<R>, base: &str) -> String {
    url_for(base, stored(app))
}

/// The window title: "LFG Luxe 2.0.0" / "LFG Lite 2.0.0" (the engine's version when it reports one).
pub fn title<R: Runtime>(app: &AppHandle<R>) -> String {
    let version = {
        let engine = app.state::<std::sync::Mutex<Engine>>();
        let guard = engine.lock();
        guard.ok().map(|e| e.info.version.clone()).unwrap_or_default()
    };
    let edition = match stored(app) { LUXE => "Luxe", _ => "Lite" };
    if version.is_empty() { format!("LFG {edition}") } else { format!("LFG {edition} {version}") }
}

/// JS the webview runs so its own localStorage agrees with the shell's choice (used for the browser banner).
pub fn sync_js(edition: &str) -> String {
    let edition = normalize(edition);
    format!("try{{localStorage.setItem('lfg.edition','{edition}');localStorage.removeItem('lfg.luxe.offer')}}catch(e){{}}")
}

/// Navigate a window to an edition, keeping its repo/branch workspace query.
pub fn apply<R: Runtime>(app: &AppHandle<R>, label: &str, edition: &str) {
    let edition = normalize(edition);
    let url = {
        let engine = app.state::<std::sync::Mutex<Engine>>();
        let guard = engine.lock();
        guard.ok().map(|e| e.info.base_url.clone()).map(|base| url_for(&base, edition))
    };
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.eval(format!("{}", sync_js(edition)));
        if let Some(url) = url {
            if label == "main" {
                let _ = w.eval(format!("window.location.href = {}", serde_json::to_string(&url).unwrap_or_default()));
            } else {
                // A workspace tab keeps its repo/branch; only the edition changes.
                let _ = w.eval(format!(
                    "const u=new URL(window.location.href);const n=new URL({url});n.search=u.search;window.location.href=n.toString();",
                    url = serde_json::to_string(&url).unwrap_or_default()
                ));
            }
        }
        let _ = w.set_title(&title(app));
    }
}

/// Switch every LFG window (main, workspace tabs) and remember the choice.
pub fn switch<R: Runtime>(app: &AppHandle<R>, edition: &str) -> &'static str {
    let edition = normalize(edition);
    if !save(app, edition) {
        // Still navigate: the webview remembers, and the engine catches up on its next save.
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.eval(format!("{}", sync_js(edition)));
        }
    }
    let labels: Vec<String> = app.webview_windows().into_keys().collect();
    for label in labels {
        if label == "main" || label.starts_with("ws-") {
            apply(app, &label, edition);
        }
    }
    edition
}

pub fn toggle<R: Runtime>(app: &AppHandle<R>) -> &'static str {
    let next = if stored(app) == LUXE { LITE } else { LUXE };
    switch(app, next)
}