# LFG Desktop (Tauri, macOS)

A personal, local-first macOS app for LFG. It keeps the existing dashboard UI and Python engine, adds native
window/tray/power/memory integration, and never uploads or synchronizes your LFG data.

## What works now

- Opens the existing LFG dashboard in a native macOS window.
- Reuses the installed `~/.lfg` plugin, config, enabled repos, runs, sessions, graphs, settings, and overrides in
  place. No migration, reinstall, account, telemetry, or server.
- Starts a private local engine on a dynamic loopback port with a random per-launch token. The token is passed to
  the child through its environment and injected into the webview; it is never put in a URL or log.
- **Overview** replaces the old Needs you page as the default cross-repo view: every LFG-enabled repo, every
  branch, with its worktrees, PRs, Claude sessions, runs and checks, plus a needs-you/failing summary.
- **Branch workspaces**: open any repo's branch as a native macOS window tab. All workspaces join one native tab
  group (`⌘⇧]`/`⌘⇧[` to switch, `⌘W` to close); each window keeps its own repo and branch. A branch with an LFG
  worktree opens that folder; otherwise the repo checkout. No git state changes.
- **Menu-bar tray** with live status rows (active sessions, needs-you, memory pressure/trend) and quick actions:
  Open LFG, Quick Ask, New Branch Workspace, Usage, Keep Awake 1 hour, Allow Sleep, Activity Monitor, Quit.
  Left click opens the app; the menu is on right click.
- Global Quick Ask: `⌘⇧Space` (when available; a conflict is logged and the tray action still works).
- Desktop panel: existing setup discovery, live/active sessions, optional Keep Awake, memory pressure, and
  native actions (Quick Ask, VS Code/Cursor, iTerm2, Finder).
- **Memory & Power** page: sampled pressure history with an interactive trend chart, rising-pressure warnings,
  top processes with explicitly confirmed Stop, Keep Awake controls, and Activity Monitor. It never auto-kills.
- **Notifications** are deliberately rare on desktop: only items genuinely waiting on you (Claude questions,
  plan approvals, permissions) and memory-pressure alerts. Finished reviews/checks/runs stay in the app's bell.
- Keep Awake modes: off, while LFG work is active, only while on power. One-shot "keep awake for 1 hour" expires
  on its own. It prevents idle system sleep only: the display can turn off and the Mac can lock.
- Closing the window hides to the tray by default; Quit stops the local engine and releases power assertions.
- Browser fallback remains available through `lfg ui`.

## What is intentionally not in this slice

- No automatic brain sync or hosted service. `.lfgbrain` export/import is manual.
- No automatic external writes. GitHub/Linear/Jira/Slack/Teams actions require preview and confirmation.
- No signed/notarized release or auto-updater. Those require an Apple Developer identity.
- Memory pressure trend is sampled while the app runs, not backfilled.
- Desktop notification actions (clicking a notification to open a page) depend on the macOS notification
  permission and the signed app bundle.

## Development

Prerequisites: macOS 12+, Rust stable (1.77+), Node.js 18+, and an existing LFG install (or a source checkout).

```bash
# From the lfg repo root:
python3 -m unittest discover -s tests            # Python tests
cd desktop
npm install                                      # Tauri CLI
npm run tauri icon ../plugin/lib/lfgcore/ui_assets/logo.svg
npm run tauri dev                                # run against your LFG install
```

For a source checkout without installing into `~/.lfg`, point the shell at the repo's CLI:

```bash
LFG_DESKTOP_LFG="$PWD/../plugin/bin/lfg" npm run tauri dev
```

Useful environment variables:

- `LFG_HOME`: the same LFG home the CLI uses (default `~/.lfg`).
- `LFG_DESKTOP_LFG`: explicit path to `plugin/bin/lfg` (development).
- `LFG_DESKTOP_TOKEN`: set by the Tauri shell for the child engine; do not set it yourself.

The engine log is `~/.lfg/desktop/logs/engine.log`. Desktop preferences are
`~/.lfg/desktop/preferences.json`.

## Security model

- The engine binds to `127.0.0.1` only and checks the Host header.
- Browser mode keeps the existing Host + Origin + `X-LFG` checks.
- Desktop mode additionally accepts a 32-byte random per-launch token, compared with `hmac.compare_digest`.
- The token is not in process arguments, URLs, or logs.
- The webview gets no generic shell or filesystem API. Native actions are narrow endpoints for known LFG
  projects: open editor, reveal in Finder, and open iTerm2.
- `desktop_open_editor`, `desktop_open_iterm`, and `desktop_reveal` reject paths outside known LFG project
  roots or `~/.lfg`.
- Memory data includes process IDs and executable names only, never command arguments or environment variables.
- External writes are not automated in this slice.

## Architecture

```text
Tauri 2 app (Rust + WKWebView)
  ├─ existing ui_assets (desktop adapter active only with window.__LFG_DESKTOP__)
  ├─ tray / global shortcut / notifications / window lifecycle
  ├─ managed Python sidecar: lfg ui --desktop --no-open --port <dynamic>
  └─ authenticated loopback HTTP (X-LFG-Desktop per-launch token)
```

The Tauri shell owns native capabilities. The Python engine owns LFG's existing data and business logic. The
renderer receives no broad Tauri capability: only notification and window permissions. Browser mode remains the
recovery path if the desktop shell fails.

## Verification checklist

- `python3 -m unittest discover -s tests` passes, including `tests/test_desktop.py`.
- `uvx ruff check plugin/lib plugin/bin/lfg tests` passes.
- `npm run tauri dev` opens the existing dashboard and shows the Desktop button.
- Studio, terminal, reviews, settings, and graphs work against the existing `~/.lfg`.
- `lfg ui` still opens in a browser and can run at the same time as the desktop app.
- Keep Awake is off by default; enabling it starts `/usr/bin/caffeinate -i`; Allow sleep now stops it.
- The memory panel shows pressure and process groups and never exposes args/env.
- Quitting the app stops the engine; force-quitting does not leave a permanent `caffeinate` process.
- A missing LFG install shows the recovery window with Retry, Show engine log, and Quit.

## Next milestones

1. Work Graph: issue ↔ branch ↔ worktree ↔ PR ↔ sessions/runs/checks.
2. GitHub Actions, SonarQube, Vercel, and Docker panels in the Work Item view.
3. Linear/Jira read + confirmed writes; VS Code/Cursor context handoff; richer iTerm2/tmux sessions.
4. Personal Brain: local verified decisions/learnings and manual `.lfgbrain` export/import.
5. Signed/notarized universal build, updater, and release hardening.