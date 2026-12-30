fn main() {
    // The app's own commands. Declaring them generates `allow-<command>` permissions, so the capabilities
    // in capabilities/ can grant exactly these to the local engine page and nothing else.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "retry_engine",
                "restart_app",
            "reveal_engine_log",
            "quit_app",
            "open_workspace",
            "close_workspace",
            "list_workspaces",
            "next_workspace_tab",
            "previous_workspace_tab",
            "quick_hide",
            "quick_resize",
            "quick_open",
            "switch_edition",
        ])),
    )
    .expect("failed to run tauri-build");
}
