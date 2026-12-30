# Changelog

All notable changes to LFG. The version lives in `plugin/.claude-plugin/plugin.json`.

## 2.1.1 (2026-12-30)
### Fixed
- **A repo tab in Luxe shows that repo everywhere.** Code, Reviews, Brain, Settings and the terminal showed the first repo opened in the main window; every page Luxe hosts now carries its tab's repo, and a repo tab no longer changes the repo the main window opens with.
- Back and forward stay within the repo you're in.
- Luxe's Issues panel lists the repo's own todos, not every project's.
- Switching repo from global search opens that repo's tab, like the repo picker.
- The Sessions list no longer fails to draw while Luxe starts.

## 2.1.0 (2026-12-29)
### Added
- **Your messages in Luxe have Rewind, Edit, Fork and Copy**, as in Claude Code and Lite: rewind the conversation, the code or both to before a message; edit a message and send it again; fork a new session from that point.
- **Claude's replies in Luxe are full Markdown**, the same as Lite: lists, tables, headings, quotes and code.
- **The model picker lists what Claude Code offers**: your account's models, every version and the always-latest aliases, with Claude Code's default named. When the list or the default changes, Luxe says so; a session whose model is no longer listed says it continues on the one you pick.
- **One terminal in Luxe**, docked under the main area: it stays open while you move between files, diffs and pages (they make room) until you close it, and you can drag it taller or shorter.
- **Reviews are simpler.** Step 1 asks the questions to settle, only when Claude is genuinely unsure, with short answers to click; skip it any time. Step 2 is the review comments, short and plain. No author summary and no scores; a References list shows which decisions from the Brain or knowledge it relied on. Talk it through is a real session in the PR's worktree, with everything a session has, kept to that PR.
- **A merged PR's review cleans up after itself**: its review worktree (only when it has no local changes), its refs and its Claude Code sessions (moved to LFG's trash). The Brain and what was learned stay.
- In Luxe: **← All reviews** when a review is open; pinned sessions sit apart under their own heading; tags show in your finish; Issues show whole titles and notes, and a click opens everything about it.
### Changed
- **The Sessions list holds your own chats.** Sessions LFG starts for one job (PR reviews and their talks, questions on lines, fix runs, commit and PR text, Linear tickets, threads on a change) open from where they began.
- The review's diff in Luxe looks like Luxe's own diff.
### Fixed
- **A new project tab opens in the edition you use** (Luxe or Lite), and switching edition from inside Luxe switches every window, so new tabs follow.
- The main window stays the welcome tab in Luxe, instead of becoming a second copy of the first project tab.
- The terminal no longer opens and closes as you switch pages in Luxe, and hosted pages no longer start shells of their own.

## 2.0.0 (2026-12-15)
### Added
- **LFG Luxe, a new edition.** An editor-centred workspace in graphite with metal finishes (gold, silver, copper, graphite, green, blue) on what the AI does. The agent and Explorer sit beside the Editor, with a flight deck that runs Track, Orchestrate, Test, Review and Ship. LFG opens in Luxe; switch back to Lite any time from the menu-bar item or Settings. LFG Lite shows the news at most three times.
- **Threads on a change.** Select lines in a diff (or press + by a line) and ask, explain, fix or test. Claude answers under the lines like a review comment; fold a thread, reply there, open it as a session, or delete it with its session. These sessions stay out of the Sessions list.
- **One ⌘F.** Global search everywhere in Luxe; in the Editor it starts on **This file**.
- **Terminal in Luxe** (⌘\`), the model can be changed mid-session, and a session menu: rename, pin, tags, fork, compact, end, delete.
- **The window and menu-bar item name the edition and version**, such as "LFG Luxe 2.0.0".
### Fixed
- Long files scroll in the hosted Editor; the side panel resizes; long names, paths and buttons no longer overflow; text size no longer shifts the layout.

## 1.5.0 (2026-12-15)

### Added
- **Search everything with ⌘F.** Outside the Editor, ⌘F searches every project LFG has. Pick what to search: **Code** (the default, every match with its line), **Symbols**, **PRs**, **Issues**, **Sessions**, **Worktrees**, or **Docs & knowledge**. Tab switches kinds; Enter opens the result, including a file at its line in the Editor.
- **Quick Ask floats over any app.** ⌘⇧Space (or the menu-bar item) opens a small box at the bottom centre of the screen, over full-screen apps too. Pick the project, ask, and it starts a new session and opens it in LFG.
- **The menu-bar item shows your plan limits.** "Session limit 73% left · resets in 2h 10m · week 96% left", taken from what Claude Code reports with each reply, with **Check Limits Now** when nothing has run yet. Overview is no longer in that menu.
- **Notifications open the session that needs you**, in its project, with the question or request in the notification.
- **Claude Code's own commands in sessions.** Typing `/` lists Claude Code's commands (`/compact`, `/context`, `/security-review` and the rest), your own and the project's custom commands, and plugin commands, next to LFG's skills.
- **Git blame in the Editor.** Right-click the line numbers → **Show git blame**: who last changed each part and when, in front of the line numbers; hover for the commit.
- **Format on save for many more languages**: Prettier or Biome, Ruff or Black, gofmt, rustfmt, shfmt, clang-format, swift-format, ktfmt, RuboCop, php-cs-fixer, StyLua, Taplo, terraform fmt, zig fmt, mix format, dart format, sqlfluff, xmllint, nixfmt, ormolu, ocamlformat, scalafmt and cmake-format, from the project's own install first. JSON is formatted even without a tool. When a formatter is missing, the Editor says which one to install.
- **Terminal: split view and renaming.** Show two terminals side by side, and double-click (or right-click) a tab to rename it.

### Fixed
- **Posting a review could fail on GitHub's usual refusals.** On your own PR an approval is posted as a comment (with a note); comments on lines outside the diff move into the review body; a leftover pending review and signed-out `gh` get clear messages.
- **Messages you send in a session show at once**, not after a refresh or Claude's first reply. A message that fails to send goes back into the box.
- **Stop works when Claude doesn't stop.** Open prompts are answered, Claude Code is interrupted, and if it's still running after a few seconds it's ended (the session can be continued).
- **The background panel no longer shows finished or stopped subagents and commands as running.**
- **Sessions header:** the end, context and ⋯ buttons no longer overlap, and the tags are trimmed to what matters (branch, changes, PR, issue).
- **Closing the only terminal tab closes the terminal.**
- **Repo tabs could show another project's name.** Each tab keeps its own project; links to another project open (or switch to) that project's tab.

## 1.4.4 (2026-12-10)

### Added
- **Brain: imported knowledge is grouped by who sent it.** Exports are signed with this Mac's user and computer name (like `varun@Varuns-MacBook`), and the Brain list shows **Yours** first, then a **From …** section for each person. Knowledge passed along keeps where it first came from; your own exports coming back stay yours.

### Fixed
- **Brain showed only one repo's knowledge when no repo was chosen.** The index followed whichever repo was touched last; with no repo selected it now lists every repo's items.

## 1.4.3 (2026-12-10)

### Fixed
- **Brain: Verify, Archive, Make shareable and Accept only worked once.** Each action redraws the list, and the new buttons had no click handler; one page-level handler now serves them all. Each action also says what it did.
- **Updating LFG Desktop could stop at "Restarting LFG…".** The restart helper now opens the copy that was just installed (by its path), ends the old app if it hasn't quit within a few seconds, and logs each step to `~/.lfg/desktop/logs/restart.log`. If LFG is still open 20 seconds later, **Quit and reopen** appears.

### Added
- **Brain: import by choosing a file.** **Import .lfgbrain…** opens the file chooser for a bundle zip, and **Import folder…** for an exported folder; no typing paths.
- **Brain: Make all shareable.** One button accepts every live item (proposed or accepted, any scope) and marks it shareable, so Export includes it. It asks first and says how many proposals and personal items it will change. Archived, rejected and superseded items are left alone, and items that look like they contain a secret are held back.

## 1.4.2 (2026-12-10)

### Fixed
- **Brain export said "Exported 0 items" when nothing was exported.** The Brain page now shows the real reason when export, import, accept, verify or share fails (for example: only accepted items marked **Shareable** can be exported).
- **Exporting to a folder that already has files in it** (like `~/Desktop`) now puts a new `<repo>-brain-<date>.lfgbrain` bundle, or `.zip`, inside it instead of refusing.
- Paths pasted with quotes (`"~/Desktop"`) work for Brain export and import.

## 1.4.1 (2026-12-10)

### Fixed
- **Undo works after switching files.** Each open file keeps its own undo and redo history (⌘Z, ⌘⇧Z), so going to another file and back no longer loses it. Undoing back to the saved text clears the unsaved dot.
- **The diff in Changes had big gaps between lines.** A general "empty state" style was being applied to the blank side of added and removed lines; every row is one line tall again, and long lines scroll sideways instead of wrapping.

- **LFG Desktop said the GitHub CLI wasn't installed when it was.** Apps opened from Finder get macOS's bare PATH, without Homebrew. The engine now uses your login shell's PATH (what Terminal sees) plus the usual tool folders, so `gh`, `node`, `uv` and the rest are found.

### Changed
- Session tags show **in front of the session's name**, on your accent colour. **Tag** opens a tag-shaped box right there: type and press Enter.
- The session menu is a plain list: **Pin**, **Tag**, **Edit**, **Delete**, one per line, no icons.

## 1.4.0 (2026-12-10)

### Added
- **Comment on code like a GitHub review.** In the Editor's Changes view, click a line number (Shift-click or drag for more) and a comment box opens right under those lines: **Ask LFG** (it only answers) or **Fix with LFG** (in its own worktree). An answer becomes a conversation under the lines: reply back and forth, open it in Studio, or delete it. Conversations come back under their lines when you return.
- **Side chats** are grouped: the Studio sidebar shows them as one **Side chats** link, and All sessions has a Side chats filter and group with **Delete these**. Each conversation can also be deleted from under its lines and from its session page.

- **Session menu**: hover a session for ⋮, or right-click it: **Pin**, **Add tag**, **Rename**, **Delete**. Pinned sessions get their own **Pinned** group under Studio and at the top of All sessions; your tags show on each session. Pins and tags are kept by LFG, so LFG Desktop and the browser see the same.
- **A shorter default sidebar**: Studio, Editor, Reviews, Docs, Usage, Memory & Power (Desktop), Integrations and Settings, with everything else under More. **Help** is pinned at the bottom, beside the version. Your saved sidebar starts from this layout once; reorder or hide as before.

### Changed
- The diff no longer shows Ask and Fix boxes all the time; they appear only for the lines you pick.
- **Replace all** always asks first and says how many matches in how many files (listing them) it will change.
- The Explorer has no tab strip on top; the find panel has more room.

## 1.3.0 (2026-12-10)

### Added
- **Editor, like VS Code.** Errors and warnings underlined as you type (Python, JSON, JS, shell, TOML and YAML, plus ruff, eslint and shellcheck when installed), with a Problems list. Git change bars beside the line numbers and M/A/D marks in the file tree. A slim bar with the branch, files changed (+/−) and the linked pull request. A **Changes** view: old and new side by side, revert a file or one change, pick lines like a GitHub review (click, Shift-click or drag the line numbers), then **Ask LFG** about them (answer only) or **Fix with LFG** in its own worktree, then apply or discard the fix and remove the worktree and session. New file, new folder, rename and delete from a right-click menu. Git-ignored files grouped in one **Ignored files** folder. Prettier (or ruff for Python) formats on save when installed. ⌘-hover a name to list where it's defined and used (the list stays open as you move into it); ⌘-click to jump. The Explorer hides in the Changes view. A **Commands** button lists everything. **⌘F** opens one find panel, like ⌘K: File, Folder or Project at the top (File when a file is open, Folder when you've picked one in the Explorer), results as you type with every match marked and grouped by file, and replace or replace all. The Explorer's search box finds files by name as you type. The Explorer and editor scroll inside the window instead of growing past it.
- **`lfg .`** (or `lfg <folder>`, `lfg <file>`) opens that repo or file in LFG's Editor.
- **⌘[ and ⌘]** go back and forward. In the Editor they move through the places your cursor has been, across files (line 600, then 340, then line 12 of the file before), like VS Code; elsewhere through pages. A small hint in the corner shows them; › tucks it against the edge.
- **Glass** (Settings → Appearance → Material): menus, the palette, sheets and the top bar are softly frosted. Your theme's colours stay as they are. On by default in LFG Desktop.
- **One loader everywhere**, in your accent colour, wherever LFG is waiting.
- **Connections**: every tool has a button now: Sign in (GitHub), Set up (Linear, SonarQube), Open Docker, Open Brain.

### Fixed
- **LFG Desktop forgot your sidebar and settings when it restarted.** Its engine now uses the same local address every launch.

### Security
- Calls that carry an API key (Jira, Vercel) go over https only and never follow redirects, so a token can't be passed to another site.
- The desktop installer only downloads from this repo's GitHub Releases.
- Python tools LFG installs are pinned to exact versions checked against known vulnerabilities; GitHub Actions are pinned to exact commits with least-privilege permissions; the Tauri CLI is pinned and installed from its lockfile.
- The Editor never writes inside `.git`, and deleting a symlink removes the link, not what it points to.

## 1.2.0 (2026-12-09)

### Added
- **Editor**, in the sidebar: an Explorer of the repo's files with a filter, files in tabs (single click previews, double click or an edit keeps the tab), editing with line numbers and syntax colouring, and ⌘S to save. **Find and replace** in a file (⌘F, ⌘⌥F) and **search and replace across the project** (⌘⇧F), each with match case, whole word and regex. If a file changed on disk since you opened it, saving asks whether to overwrite or reload. It works offline, only inside the repo, and never writes inside `.git`.

### Fixed
- **Updates restart LFG on the new version.** After **Update now** (LFG) or **Update and restart** (LFG Desktop), the app restarts itself and opens on the new version; you no longer quit and reopen it. The browser dashboard restarts its server on the same port and reloads the page. Apps from 1.1.x restart without AppleScript, which needed macOS Automation permission and could fail silently.

## 1.1.1 (2026-12-09)

### Fixed
- **The menu-bar item now opens over full-screen apps.** The menu is now macOS's own status-item menu, the way native menu-bar apps work, so it opens on every Space without bringing LFG forward first. Its rows still update in place.
- **New repo tabs open at the end of the tab bar.** Each new tab was inserted right after the main window, which pushed earlier tabs to the end.

## 1.1.0 (2026-12-09)

### Added
- **LFG Desktop updates itself.** When a newer LFG Desktop is released, the app offers **Update and restart**: it downloads the release, checks it, replaces the app in place and reopens it. LFG Desktop 1.0.0 gets this through this LFG update, since the app's pages come from your LFG install.
- The memory notification now comes when **90% of RAM is in use** (or pressure turns critical), names the app using the most, and stays quiet until use drops below 85%.

### Fixed
- **Repo tabs showed the wrong repo.** Opening a tab saved its repo as "the last repo" for every window, so the main window could reopen on it. Each tab now keeps its own repo, the main window keeps its own, and native tabs are titled by repo.
- **The menu-bar item now works over full-screen apps.** LFG comes to the Space you're on, then returns to normal when you leave it, so it can still go full screen itself. The menu also no longer closes under the pointer when its graphs refresh.

## 1.0.0 (2026-12-08)

**LFG Desktop is here.** A native Mac app for the LFG you already have: repo tabs, a menu-bar view of memory and Claude usage, native notifications and shortcuts. After this update, open the dashboard (`lfg ui`) and click **Install LFG Desktop**, or run `lfg desktop install`. The browser dashboard keeps working as before.

### Added
- **LFG Desktop (Tauri, macOS)** — a local-first desktop shell around the existing dashboard and Python engine. It reuses `~/.lfg` in place, starts a private loopback engine with a per-launch token, and adds a native window, menu-bar tray, global Quick Ask (`⌘⇧Space`), notifications, and a Desktop panel with Keep Awake, memory pressure, VS Code/Cursor, iTerm2 and Finder actions. No account, telemetry, server, or brain sync. See [docs/desktop.md](docs/desktop.md).
- **Overview** — one page across every repo LFG knows: what needs you first, then each branch's worktrees, PRs, Claude sessions, runs and checks.
- **A simpler sidebar** — a short list by default; drag pages to reorder, right-click to hide (they move under More) or show. ⌘1–⌘9 follow your order.
- **Repo tabs (desktop)** — ⌘T opens another repo in its own native tab, with its own branch and terminal.
- **Usage** — a clean interactive chart (hover for the day, click for its models) and four headline numbers.
- **Keyboard shortcuts** — ⌘K command palette, ⌘/ for the full list, and native menus in the desktop app.
- **Sky themes** — Settings → Appearance: a faint Constellations, Solar system or Galaxy backdrop. New defaults: Graphite, orange, Constellations.
- **One-click LFG Desktop install** — the browser dashboard offers the macOS app first, once per release; one click downloads it from GitHub, installs it in Applications and opens it (or run `lfg desktop install`). If macOS blocks it the first time, System Settings → Privacy & Security → *Open Anyway*.
- **The browser dashboard stays fully supported** — everything it did keeps working; the new native features (repo tabs, menu bar, Keep Awake, native notifications) are in LFG Desktop.
- **Memory & Power** — an interactive pressure history chart, rising-pressure alerts, and confirmed stop controls for user-selected processes. LFG never auto-kills.
- **Needs-only desktop notifications** — macOS notifications are reserved for Claude questions, plan approvals, permissions and memory alerts. Finished jobs stay in the app's bell.
- **Keep LFG awake (optional)** — off by default; choose *while LFG work is active* or *only while on power*, or *keep awake for 1 hour*. It prevents idle system sleep only: the display can turn off and the Mac can lock. The tray's *Allow sleep now* releases it immediately.
- **Memory Pressure** — normal/warning/critical pressure, available/compressed/swap memory, process groups and top processes in the desktop panel. Read-only: no automatic killing of apps or Claude sessions.

### Changed
- In-app notifications are kept for a day; terminal-notifier is installed with Core so macOS notifications open the right page; each repo gets its own terminals.
- Tools & connections moved into Integrations, laid out like Feature packs.
- `lfg ui` can be launched by the desktop shell with `--desktop`, a dynamic loopback port and an `LFG_DESKTOP_TOKEN` environment variable. Browser mode keeps its existing Host/Origin/`X-LFG` checks; the token is never in URLs or logs.

### Fixed
- Studio's sidebar shows its sessions as soon as the dashboard opens (it waited for a slow Linear call, or up to 30 seconds), and the session list no longer comes up empty when sessions are deleted while it loads.
- Switching repos in the sidebar now leaves the page you were on for the old repo (a review, a chat, a run, a doc, a todo, a conflict) and opens that page's start for the new one; Studio opens a new chat. Settings, Integrations, Usage, Skills and Help stay as they are.
- `lfg ui` no longer floods the terminal with `Python(1234) MallocStackLogging: …` lines when the environment sets `MallocStackLogging`: the variable is dropped for what the dashboard starts and those lines are filtered from its output (real errors still show).
- Ctrl-C: live Studio sessions stop together with one 5-second deadline, and a second Ctrl-C ends them at once instead of printing a traceback.
- No more `AppleEvent timed out (-1712)` when the browser is slow to open the dashboard (the URL goes to `osascript` on stdin, so the edit key never shows in `ps`), and no `BrokenPipeError` tracebacks when a page hangs up early.
- After an update, a page from the new version talking to an `lfg ui` that's still running the old one says to restart `lfg ui`, instead of "unknown view".
- Background Claude Code runs no longer show up as desktop sessions in Studio when `lfg ui` was started from inside Claude Code.
- Fixed the 22 lint errors failing CI on `main`.
- Clicking an option in Claude's questions could scroll the page into empty space (a black screen) and miss the click: each option's hidden checkbox was placed against the page instead of its own row, which also made the Studio page taller than the window.

### Added
- **One model picker everywhere, with the models your Claude Code can run**: Reviews, Studio (a new session's model, new) and Settings → Agent models now share the same picker, listing every model by family and version. *Check which models work* (after you confirm) sends one tiny request per model from an empty folder with no tools, and the pickers then leave out what your Claude Code can't run; ✓ marks models known to work on your account. Agent model settings accept any model, not just Opus, Sonnet and Haiku.
- **Attach files to a review**: before starting, re-running or trying a review again, or reading your PR's comments, add designs, specs, screenshots or documents (the paperclip, drop them on the instructions, or paste a screenshot). The AI reads each one first as context; the chat on that review can still read them, and the chat shows what was attached.
- **Pick the model for a review**: starting a review, re-running it, trying again and reading your PR's comments each have a model picker listing every Claude model by family and version (Fable 5.2/5.1/5, Mythos 5.2/5.1, Opus 5.5 to 4.6, Sonnet 5.5/5/4.6, Haiku 5.5/4.5), your account's extras from Claude Code (such as Fable 5.1 with 1M context), the always-latest aliases, or LFG's setting; ★ marks what your account offers and ✓ what you've run before. The review's chat keeps the same model, the header shows which one, and your last pick is remembered.
- **Open a background run's session**: the review page has *AI session* (what the review's AI read and did), each fix run has *Open session* (also on its Runs page and in the chat's fix messages). Fix runs now keep their session id; older ones are found by their run folder.
- **Stale sessions and deleting**: in every All sessions tab, sessions untouched for more than a week get a checkbox and a bar to select them all (or the ones a search finds) and *Delete selected*; a *Stale* tab lists only those; any session can also be deleted from its row or its ⋯ menu. Deleted transcripts are moved to `~/.lfg/trash/sessions/`, so they can be put back by hand; a session running here is never deleted.
- **Sessions show their worktree**: in the sidebar and in All sessions each session shows the worktree it works in or made (from `git worktree add`, `lfg worktree new` or EnterWorktree); a worktree since removed is struck through.
- **Start fresh** on a review: clears everything LFG has for that PR (the AI's analysis, decisions and notes, the chat, the review worktree) and starts it like the first time. The fix runs' changes are kept or put aside in a git stash, your pick; the old review is archived, not deleted, and nothing on GitHub changes.
- **Fix it from the review chat**: say what to change beside the review analysis and a fix run does it on the PR's branch, with the AI's last answer as context; changes stay uncommitted and the result comes back into the chat.
- **Worktrees show their PR**: in Studio each worktree is tagged *Review of #N* or *Fixes for #N* (links to that review), review worktrees are listed too, and the session location picker says the same.
- **A session's changes, by worktree**: files a session edited in one of the repo's worktrees are listed under that worktree (not "Outside this project"), with where its branch stands and *Merge into <branch>* for the branch picked in the sidebar.
- **Resolve conflicts** (new Conflicts page): check two branches for conflicts before merging (git works it out alone, nothing changes), or resolve a merge, rebase or cherry-pick that stopped. Only the conflicting parts, both sides side by side, each with a plain AI summary and what keeping one side, the other or both would do. Save files as picked, or **Merge into main** in one click (its own worktree, one merge commit, the base branch moved only if it's safe; never pushed).
- **Update your PR stacks**: your open PRs and stacks against the branch each sits on (up to date, behind, conflicts). *Update the stack* merges bottom first, clean steps for you, stops on conflicts, then carries on; ends with one `git push` command.
- **Needs you**: one page (with a sidebar count) for everything waiting on you across every project: Claude's questions, review requests, your PRs that need a hand, runs to look at, conflicts, todos and failed jobs. Each row opens the exact page.
- **Todos, redesigned**: a Linear-style list; click a todo for its sheet with the whole Linear ticket (status, priority, assignee, estimate, labels, branch, comments) changed in place from searchable pickers.
- **A terminal in the dashboard**: Ctrl+` (or the top-bar button) opens your login shell in the project folder, with tabs; shells survive a reload.
- **Rename sessions** in place: click a session's title, or the ✎ on any session in the sidebar or All sessions (Enter saves, Escape cancels). Saved the way Claude Code's `/rename` is, so `claude --resume` and the desktop app show the new name too, and the latest rename wins wherever it was made.
- **Studio → Resume a session**: on a new session, paste a session ID (or `claude --resume <id>`, or its transcript's path) to continue that session instead. It opens in its own project (or offers to switch to the project it belongs to) and says plainly when there's no such session.
- **Reviews: a backlog, people tags, and asking for reviews**: tick PRs on *Waiting on me* and *Add to backlog*; the new *Backlog* tab keeps them in your order (move up or down, take off, *Review next*), and a PR in your backlog shows only there, not on *Waiting on me*. Authors show as @login tags (yours as You); on *My PRs* each reviewer shows where they stand (approved, changes requested, commented, asked). *Request review* asks everyone on your PR again in one go (bots left out; you untick anyone), after you confirm.
- **Comments on your PR**: see the lines each comment is on (GitHub's diff hunk, or the lines at the PR's head), and add a private *Note for the AI* per comment that the fix run follows.
- **Reviews**: comment from the Diff tab (Comment or Request changes, inline on the lines), and *Questions to settle* as an accordion, each with its own discussion; settling one updates the comments it decides.
- **Todos linked to Linear** (through Claude Code's Linear sign-in): ticket details, status both ways, comments and replies, labels, estimates.
- **Export** any run, review, check, doc or knowledge entry to Markdown or PDF.
- **Mermaid diagrams** in docs and Markdown are drawn (vendored mermaid, served locally).
- Studio's background-work panel is an accordion: the panel folds to its header (remembered in this browser), and each subagent or command is one line that opens to its details; what's open survives the page's refreshes.
- **Claude's questions and plans in Studio**: when Claude asks (AskUserQuestion), the session shows each question with its options to pick (several for multi-select, 1-9 keys, or your own answer) and Send or Skip, instead of an Allow/Deny prompt with the raw JSON. Answers go back the way Claude Code's own picker sends them. A plan (ExitPlanMode) shows as a document with Approve plan or Keep planning (with what to change). Neither is ever auto-allowed by "Allow for this session", which used to let later questions through unanswered. Several questions in one ask show as tabs in one card (Next, Back, a tick on each answered tab), so the card stays one question tall. Answered questions show what you picked.
- Toasts are one short line with a dot in your accent colour (red when something failed), gone after 6 seconds; the details stay in the bell. Bell icons use the accent colour too.
- **What a session changed**: a session's header shows "N files changed +x −y · View changes", which opens every file it edited or created as diffs (the Reviews diff view: file tree, filter, folding), one hunk per edit with when it was made. Built from the session's own transcript, so it shows exactly what Claude did there, even after commits, and leaves out denied or rewound edits. Shell commands that can change files (sed, scripts, installs, formatters) are listed alongside, since they aren't recorded as edits. Select lines there (drag down the numbers, or click then shift-click) to **Ask** about them or **Make this change**: it goes into the same session as the next message, with the file, the line range and the selected lines, so Claude knows exactly what you mean. A session that isn't running is continued first.
- **Studio shows background work**: beside a session (above the composer on narrow screens), its running subagents (type, task, steps so far, what it's doing now) and background commands, plus what finished in the last 20 minutes. Read from Claude Code's transcript and its `subagents/` folder, so it works for terminal sessions too. Work a session started but stopped reporting on shows as "no news for 15 min" instead of claimed as running. Background-task notifications no longer show as messages you typed.
- Studio fills the window at every text size (Small left a gap under the composer).
- **README gallery**: six screenshots of the dashboard (`docs/gallery/`) in a 3 × 2 grid. Theme previews in Appearance now draw in your accent colour.
- **Orange is LFG's accent colour now** (logo, favicon, heroes, buttons). Blue and the others are still in Settings → Appearance. A blue saved before this change was just the old default, so it switches to orange; blue picked from now on stays.
- **Launch film** on the home page: a "The launch film" section (and a Film link in the top nav) to watch it any time, plus a popup that plays it once: it counts as seen the moment it shows, so the next `lfg ui` goes straight to the home page even if you quit mid-film (remembered in `~/.lfg/state/tours.json` as `launch-video`). The video streams from GitHub; the page's CSP allows media from GitHub's asset hosts only.
- **Star LFG, only if you want to**: `lfg setup` asks once in a terminal when the GitHub CLI is signed in (Enter means no), and the dashboard's Star buttons star it in one click from your account (or open GitHub when `gh` isn't signed in). LFG never stars or writes to GitHub on its own. Remembered in `~/.lfg/state/github.json`.
- **README**: a one-command install, and a prompt to paste into Claude Code so it sets LFG up for you.
- Sidebar foot: the LFG version, an "available" tag when a newer one is out, and a button to check now; a faint glow in the accent colour.
- **The brand follows your accent colour**: the logo, the favicon and every hero glow (home, Welcome, intro) are drawn from the accent, so picking violet, green, orange or rose recolours them too. Diff threads and the AI's text in reviews now use the app's own look (hairline card, avatar rows) instead of violet panels and chat bubbles.
- **Appearance** (Settings → Appearance): System, light or dark; three light themes (LFG, Paper, Mist) and three dark (Midnight, Graphite, Carbon); accent colour, density, text size, background glow and motion. Kept per browser.
- **Docs, reorganised**: *Getting started* (what LFG is, how it works, everyday commands), graphify's *Code wiki* (call flows, the architecture map and one page per area of the code), and *Your docs*, which you can now write and edit in the dashboard in Markdown, for the project or a branch. LFG's own playbooks are no longer listed as docs.
- **Add knowledge**: paste a note, decision, lesson or rule in Markdown on the Knowledge page. Saved in `~/.lfg/repos/<repo-id>/knowledge/` (`lfg repo knowledge`), and Claude is told to read your docs and knowledge in that project.
- **A logo**, and a thank-you on the home page to the open-source projects LFG is built on.
- **Product home** (what `lfg ui` opens): a full-screen page with the pitch, the flow from one sentence to a shipped change, a snapshot of each feature (talk-to-the-diff reviews, Insights questions, hotspots, why-is-this-here history, runs, guard rails, Dictate), and a button into the dashboard.
- **Intro journey** for first-time users: six steps, one feature each with its snapshot, then pick what you'll use; it ends on the dashboard with its tour. Replay it from the home page.
- **A tour for every page**: the Tour button in the top bar explains the page you're on.
- **Sharper finish**: small corners (3-6px) everywhere, one spacing scale, quieter shadows. Todos show status as a coloured tag, the project as a tag, and roomier rows.
- **New look**: the dashboard is card-based and blue. Light mode is soft white and blue, dark mode deep navy, both with a faint blue glow; Welcome gets the full LFG hero. Things that behave alike share a card (Settings → General is now Features, Updates, How LFG works, Agent models, Dashboard and disk space). Pill tags and status badges, blue checkboxes, switches for on/off settings, segmented tabs, dark code panels, task-list checkboxes in docs (`- [ ]` / `- [x]`), numbered review questions and a commit timeline in Insights.
- **Welcome** (dashboard, or `lfg onboard`): pick the features you use (building code, reviews, security, docs and knowledge, planning) and the sidebar shows only their pages. Change it any time in Settings → General (switches apply at once, plus "Show every page"). Nothing is hidden until you choose, and installs from before this keep every page. Stored in `~/.lfg/state/onboarding.json`, not config.json.
- **Update check**: the dashboard asks GitHub for LFG's latest version at most once a day (`updates.auto_check`, on by default; "Check for updates" in Settings; `lfg update`). A banner shows the new version, what's new, and the command to run (`git pull && ./install.sh` in your clone); close it to hide it for that version. Only the version file and changelog are fetched; nothing about you or your code is sent, and LFG never updates itself.
- **Insights** (dashboard, under This project): understand code you didn't write without opening an editor. *Your changes* reviews everything the branch changes, committed or not, and adds the questions a senior engineer would ask before approving it, the fragile files it touches, and the findings that keep coming back. *Hotspots* ranks files by fixes and churn from git history, with the reasons. *Files* explains a file and, for any function, why it's there: the commits that shaped it with their issues, tickets and PRs as links. Read-only git, nothing leaves the machine. Also `lfg hotspots`, `lfg why <file>[:lines]` and **/lfg:why**.
- **Check-ins**: once you start using a feature you hid (its skill used 3+ times, or its page already has something to show), the dashboard offers its pages once: *Show it* or *Not now* (asked again after a month at the earliest; never in the first days, never more than once a week). From the skills LFG already records per reply.
- **Tests from past bugs**: test ideas now include one per fix commit on the file in the last year, and a test file to start from in the project's own style (pytest, unittest, vitest or jest, reusing how existing tests import the module). Every test is skipped until written, so it runs as-is. Copy from Insights → Files.
- **Debt trend**: hotspots and folders say when fixes are rising (the recent half of the window vs the half before).
- **Team decisions in review questions**: Your changes asks whether the change still follows a decision record or dev-graph decision that names a changed file or its module.
- First setup in a terminal offers to open the dashboard, which starts on Welcome.
- Fix detection (hotspots, history, recent fixes, regression ideas) no longer counts release roll-ups like "LFG 0.3.0: … fixes" as bug fixes.
- **/lfg:explain5**, **/lfg:review-coach**, **/lfg:suggest-tests** (and `lfg explain5`, `lfg review-coach`, `lfg suggest-tests`): quick heuristic first passes (a file in plain terms; secrets, eval, swallowed errors and queries in loops at `file:line` across the branch's changes; test ideas per function with the case each targets). The skills tell Claude to check every finding in the code before repeating it.

## 0.3.0 (2026-10-20)

### Added
- **Docs page as a tree**: project docs at the top (LFG's Wiki, glossary, Decisions, docs you asked for), then one folder per branch. Claude writes docs you ask for to `lfg repo docs` (project-wide) or the new `lfg repo docs --branch` (this branch's work), never into the repo unless you name a path. The repo's own markdown and graphify's per-cluster pages ("plugin · re") are no longer listed.
- **LFG Dictate** (`lfg add dictate`, or Settings → Claude Code → Feature packs): hold Option+Space anywhere on the Mac to dictate, double-tap for hands-free, Esc or the shortcut again to finish. Text always goes two places: where the cursor is (pasted, or typed with `dictate.insert type`) and the clipboard, so it can be pasted again. Transcription runs on-device with Cactus Compute's Whistle model through cactus-needle 3.2.8, which LFG always starts with its telemetry off and Hugging Face offline. **Clean up with Claude** (on by default, `lfg dictate cleanup off` to keep everything on the Mac) sends text only (never audio) to Claude and falls back to the raw text if that fails. No audio or transcript is kept. Ships dormant: nothing is downloaded, installed or asked for until turned on, and `lfg remove dictate` deletes everything through the change ledger. The shortcut can be changed (Right Option, Fn, Control+Space, Command+Shift+Space), with a warning when a known app also claims it. Dictate runs as its own small app, **LFG Dictate** (`~/.lfg/dictate/LFG Dictate.app`, built and signed locally), so macOS asks for Microphone and Accessibility permission by that name. A quiet pill at the bottom centre of the screen shows only voice-level bars while listening, dimmed bars while transcribing, and text only when it has something to say. Its options (shortcut, paste or type, Clean up) sit on the Dictate row in Settings → Claude Code and in `lfg dictate cleanup on|off`, `lfg dictate insert paste|type` and `lfg dictate shortcut <preset>`; these are user-only (the guard blocks agents from them). `lfg dictate status|restart` (status also says where the last dictation went and why, never the words). Everyone, on a fresh install or after an update, learns about Dictate once: while it's off, a **New: LFG Dictate** banner sits above every dashboard page (Turn it on / Take the tour / close) with a tour; once it's on, the tour is offered once (Start tour / Skip) unless it was already finished. The tour walks through every control (gestures and the listening pill, shortcut, paste or type, Clean up, Add or Turn off, terminal commands); the Dictate row shows its controls greyed while it's off so they can be pointed at. Both are remembered in `~/.lfg/state/tours.json` and can be replayed from "Take the tour" on the Dictate row. `lfg setup` prints "New in LFG 0.3.0" after an update.

### Fixed (Dictate)
- Dictation in Chrome, Electron apps (Slack, VS Code, Claude) and other apps that don't report their focused field was left on the clipboard ("Copied") instead of being pasted. Dictate now always pastes (or types) where the cursor is, and also leaves the text on the clipboard.
- **Commit approval** (`guard.allow_commits`, on by default; Settings → Claude Code → Safety): `git commit` becomes a Claude Code approval prompt instead of a hard block. Push, merge, rebase, amend, `--no-verify`, PRs, secret reads and deploys stay blocked. Hardened mode leaves out its `git commit` deny rule while this is on.

### Changed
- Pentest and Headroom are labelled **Experimental** in setup, `lfg packs`, the dashboard and the README, each with a one-line warning.
- LFG is macOS-only: `lfg setup` now refuses other systems, like `install.sh`.
- The promise is now "never pushes or deploys; commits only with your approval".

### Fixed
- The guard no longer treats a heredoc's text as commands (`cat > notes.md <<'EOF' ... git commit ... EOF` is a file write). A heredoc fed to a shell (`bash <<EOF`) is still checked, and so is `$(...)` in an unquoted heredoc.
- The guard allows `curl <api> | python3 -c "<parse>"`: inline code reads the download as data. Piping into a bare interpreter, or inline code that executes what it reads, is still blocked.

## 0.2.0 (2026-10-14)

LFG no longer changes Claude Code for every session on the machine. It is now installed off, turned on per repo, and every change it makes outside `~/.lfg` is recorded and reversible.

### Added
- `lfg setup`: looks at the machine (read-only), prints a plan, and applies it only after a yes. A failed step rolls back that run's changes. `install.sh` is now a thin wrapper around it.
- `lfg enable` / `lfg disable`: turn LFG on or off for one repo, using Claude Code's per-repo plugin setting (`.claude/settings.local.json`). `--everywhere` is available but not the default.
- Change ledger (`~/.lfg/state/ledger.json`, `claudecfg.py`): every outside change is backed up, written with compare-and-swap, and undoable. Added `lfg changes [undo <id>]`.
- `lfg uninstall [--dry-run] [--keep-data]`: undoes everything, including what older versions did, and lists the tools and repo graph folders it leaves.
- Feature packs (`lfg packs`, `lfg add`, `lfg remove`): security, shipcheck, pentest, knowledge, linear, headroom. Core installs only uv, gh, code-review-graph and graphify.
- Dashboard **Skills** page: every skill from every source, with name clashes, context cost and an auto-invoke switch.
- Dashboard **Settings → Claude Code**: where LFG is on, packs (installed in the background), hardened mode, Headroom scope, MCP status, your setup (read-only), leftovers from older versions, and every change with Undo.
- Migration from older installs. `lfg setup`, the dashboard and `lfg uninstall` detect the old global deny rules, the `CLAUDE.md` block (only if unedited), the user-scope MCP servers, global Headroom routing and the plugin being on everywhere, and offer to remove exactly those.
- Hardened mode: Claude Code deny rules behind the guard, written per repo, never to user settings.
- `lfg mcp <name>`: the plugin's own MCP servers, with a no-tools stub when a pack isn't set up.
- Open-source project files: CI, contributing guide, security policy, code of conduct, issue templates.

### Changed
- `bin/` and `lib/` moved into `plugin/`, so the plugin is self-contained. Hooks call `${CLAUDE_PLUGIN_ROOT}/bin/lfg`.
- Plugin manifest: `defaultEnabled: false`, plus homepage and repository fields. MCP servers moved from user scope into `plugin/.mcp.json`, so agent tool names are now `mcp__plugin_lfg_<server>__*`.
- Hooks exit at once in repos where LFG is off, match only the tools they inspect, and start Python with `-S`. Measured with Anaconda Python, an off-repo hook dropped from about 196 ms to 64 ms. SessionStart caches `gh auth status` for an hour, and Stop reads only the new part of the transcript.
- Headroom is opt-in and scoped (`headroom.scope`: off / repos / everywhere), and refused on Bedrock, Vertex and Foundry.
- The guidance that used to be appended to `~/.claude/CLAUDE.md` is now session context, and only in LFG repos.
- Skill edits from the dashboard no longer write into Claude Code's plugin cache, because the local marketplace loads the plugin in place.
- The guard blocks agents from running `lfg setup|enable|disable|uninstall|add|remove|changes undo|headroom setup|off` and from editing `~/.lfg/state` or `enabled.json`.
- Skills are documented as `/lfg:<name>`, and `/lfg:which` recommends namespaced names.
- Ignore entries go in each repo's `.git/info/exclude` instead of the global gitignore.

### Dashboard
- New look: a calm, document-style workspace in the spirit of Notion. It has warm neutral colours, system fonts, a sidebar with icons and project and branch switchers, a breadcrumb bar, large page titles, lists and tables on light dividers instead of boxes, tinted status labels, coloured callouts for what needs you, expandable toggles, a side panel for files, and a full dark theme. It fits at phone width with no sideways scrolling.
- Data fixes found by checking every page against seeded runs, real code graphs and usage:
  - The ship check's checklist was never shown ("0 of 0 checks passed"). It is now counted and listed, including items left for you to do and items that don't apply.
  - Review feedback is matched to the run it was given on (finding IDs like R-1 repeat across runs).
  - A run's "next step" names what is blocking it first, most serious first (failing checks, then a blocked review, a security problem, review changes, then the ship check), instead of the next missing file. Progress counts only the steps actually done, so a review-only run no longer shows "8 of 10".
  - A pentest that didn't run is flagged. Run documents are listed in pipeline order.
  - Home's "needs your attention" only nags about packs you added and says what to do ("GitHub CLI isn't signed in: run `gh auth login`"). The issues tile no longer shows 0 when dev-graph is unreachable, and a dev-graph that refuses LFG's token is explained with a fix.
  - Home and Usage count tokens the same way.
  - Code: test functions are left out of "where changes are riskiest", areas get readable folder names instead of `__init__.py`, and docstrings are labelled as what they are, with locations as `file:line`.
  - Docs: vendored third-party files are no longer listed as your team's docs.
  - Usage shows this project's tokens per run.
  - Skill names are shown as `/lfg:<name>` throughout.

### Removed
- Global `permissions.deny` rules, the global `CLAUDE.md` block, user-scope MCP registration, global gitignore and `core.excludesFile` changes, and routing all Claude Code traffic through Headroom by default.
- References to design documents that weren't in the repository.

## 0.1.0

First version.
