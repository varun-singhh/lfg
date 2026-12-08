//! Native JavaScript dialogs for the app's webviews.
//!
//! WKWebView shows `alert()`, `confirm()` and `prompt()` only when its UI delegate implements the matching
//! methods, and wry's delegate does not: in the app, every `confirm()` silently answered "Cancel" and every
//! `alert()` was swallowed. This adds the three methods to wry's delegate class at runtime, showing them as
//! ordinary macOS alerts. All webviews share that class, so it is done once.

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_char, CStr};
    use std::sync::Once;

    use block2::Block;
    use objc2::ffi::class_addMethod;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, ProtocolObject, Sel};
    use objc2::{msg_send, sel, MainThreadMarker};
    use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSTextField};
    use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};
    use objc2_web_kit::{WKUIDelegate, WKWebView};

    static ONCE: Once = Once::new();

    /// `text` as an alert: the first line is the title, the rest the explanation.
    fn alert(mtm: MainThreadMarker, text: &NSString) -> Retained<NSAlert> {
        let s = text.to_string();
        let (head, rest) = match s.split_once('\n') {
            Some((h, r)) => (h.trim().to_string(), r.trim().to_string()),
            None => (s.trim().to_string(), String::new()),
        };
        let a = NSAlert::new(mtm);
        a.setMessageText(&NSString::from_str(if head.is_empty() { "LFG" } else { &head }));
        if !rest.is_empty() {
            a.setInformativeText(&NSString::from_str(&rest));
        }
        a
    }

    extern "C-unwind" fn run_alert(
        _this: *mut AnyObject,
        _cmd: Sel,
        _webview: *mut AnyObject,
        message: *mut NSString,
        _frame: *mut AnyObject,
        done: *mut Block<dyn Fn()>,
    ) {
        if let (Some(mtm), Some(message)) = (MainThreadMarker::new(), unsafe { message.as_ref() }) {
            let a = alert(mtm, message);
            a.addButtonWithTitle(&NSString::from_str("OK"));
            a.runModal();
        }
        if let Some(done) = unsafe { done.as_ref() } {
            done.call(());
        }
    }

    extern "C-unwind" fn run_confirm(
        _this: *mut AnyObject,
        _cmd: Sel,
        _webview: *mut AnyObject,
        message: *mut NSString,
        _frame: *mut AnyObject,
        done: *mut Block<dyn Fn(Bool)>,
    ) {
        let mut ok = false;
        if let (Some(mtm), Some(message)) = (MainThreadMarker::new(), unsafe { message.as_ref() }) {
            let a = alert(mtm, message);
            a.addButtonWithTitle(&NSString::from_str("OK"));
            a.addButtonWithTitle(&NSString::from_str("Cancel"));
            ok = a.runModal() == NSAlertFirstButtonReturn;
        }
        if let Some(done) = unsafe { done.as_ref() } {
            done.call((Bool::new(ok),));
        }
    }

    extern "C-unwind" fn run_prompt(
        _this: *mut AnyObject,
        _cmd: Sel,
        _webview: *mut AnyObject,
        prompt: *mut NSString,
        default: *mut NSString,
        _frame: *mut AnyObject,
        done: *mut Block<dyn Fn(*mut NSString)>,
    ) {
        let mut answer: Option<Retained<NSString>> = None;
        if let (Some(mtm), Some(prompt)) = (MainThreadMarker::new(), unsafe { prompt.as_ref() }) {
            let a = alert(mtm, prompt);
            a.addButtonWithTitle(&NSString::from_str("OK"));
            a.addButtonWithTitle(&NSString::from_str("Cancel"));
            let field = NSTextField::initWithFrame(
                mtm.alloc(),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(300.0, 24.0)),
            );
            if let Some(d) = unsafe { default.as_ref() } {
                field.setStringValue(d);
            }
            a.setAccessoryView(Some(&field));
            a.window().setInitialFirstResponder(Some(&field));
            if a.runModal() == NSAlertFirstButtonReturn {
                answer = Some(field.stringValue());
            }
        }
        if let Some(done) = unsafe { done.as_ref() } {
            let ptr = answer.as_ref().map(|s| Retained::as_ptr(s) as *mut NSString).unwrap_or(std::ptr::null_mut());
            done.call((ptr,));
        }
    }

    unsafe fn add(cls: *const AnyClass, sel: Sel, imp: Imp, types: &CStr) {
        // class_addMethod leaves an existing implementation alone, so this never overrides wry's own.
        class_addMethod(cls as *mut AnyClass, sel, imp, types.as_ptr() as *const c_char);
    }

    pub fn install(webview: *mut std::ffi::c_void) {
        ONCE.call_once(|| unsafe {
            let Some(view) = (webview as *mut WKWebView).as_ref() else { return };
            let Some(delegate): Option<Retained<ProtocolObject<dyn WKUIDelegate>>> = view.UIDelegate() else {
                return;
            };
            let obj: &AnyObject = ProtocolObject::as_ref(&delegate);
            let cls: *const AnyClass = msg_send![obj, class];
            add(
                cls,
                sel!(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:),
                std::mem::transmute::<_, Imp>(run_alert as extern "C-unwind" fn(_, _, _, _, _, _)),
                c"v@:@@@@?",
            );
            add(
                cls,
                sel!(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:),
                std::mem::transmute::<_, Imp>(run_confirm as extern "C-unwind" fn(_, _, _, _, _, _)),
                c"v@:@@@@?",
            );
            add(
                cls,
                sel!(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:),
                std::mem::transmute::<_, Imp>(run_prompt as extern "C-unwind" fn(_, _, _, _, _, _, _)),
                c"v@:@@@@@?",
            );
        });
    }
}

/// Make `alert()`, `confirm()` and `prompt()` work in this window's webview (and so in every later one).
pub fn install<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    {
        let _ = window.with_webview(|wv| imp::install(wv.inner()));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}
