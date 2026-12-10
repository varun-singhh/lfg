//! Showing the main window over another app's full-screen Space.
//!
//! macOS draws a regular window only on its own Space. When the menu-bar item or Quick Ask asks for LFG while
//! another app is full screen, the window may join the current Space for that visit (MoveToActiveSpace +
//! FullScreenAuxiliary). When LFG loses focus the window goes back to normal, so it can still be made full
//! screen itself. A window that is already full screen is left alone: activating the app goes to its Space.

#[cfg(target_os = "macos")]
mod imp {
    use std::sync::atomic::{AtomicBool, Ordering};

    use objc2::rc::Retained;
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
    use tauri::{Runtime, WebviewWindow};

    const VISIT: NSWindowCollectionBehavior = NSWindowCollectionBehavior(
        NSWindowCollectionBehavior::MoveToActiveSpace.0 | NSWindowCollectionBehavior::FullScreenAuxiliary.0,
    );
    /// Whether the bits are ours to take back (they weren't on the window before).
    static JOINED: AtomicBool = AtomicBool::new(false);

    fn ns<R: Runtime>(w: &WebviewWindow<R>) -> Option<Retained<NSWindow>> {
        let ptr = w.ns_window().ok()? as *mut NSWindow;
        unsafe { Retained::retain(ptr) }
    }

    pub fn join<R: Runtime>(w: &WebviewWindow<R>) {
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            let Some(win) = ns(&w2) else { return };
            if win.styleMask().contains(NSWindowStyleMask::FullScreen) {
                return;
            }
            let b = win.collectionBehavior();
            if b.0 & VISIT.0 != VISIT.0 {
                win.setCollectionBehavior(NSWindowCollectionBehavior(b.0 | VISIT.0));
                JOINED.store(true, Ordering::SeqCst);
            }
        });
    }

    pub fn leave<R: Runtime>(w: &WebviewWindow<R>) {
        if !JOINED.swap(false, Ordering::SeqCst) {
            return;
        }
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            if let Some(win) = ns(&w2) {
                let b = win.collectionBehavior();
                win.setCollectionBehavior(NSWindowCollectionBehavior(b.0 & !VISIT.0));
            }
        });
    }
}

pub fn join_current_space<R: tauri::Runtime>(w: &tauri::WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    imp::join(w);
    #[cfg(not(target_os = "macos"))]
    let _ = w;
}

pub fn leave_current_space<R: tauri::Runtime>(w: &tauri::WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    imp::leave(w);
    #[cfg(not(target_os = "macos"))]
    let _ = w;
}
