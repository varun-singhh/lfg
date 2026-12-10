use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EngineInfo {
    pub base_url: String,
    pub port: u16,
    pub pid: u32,
    pub version: String,
    pub lfg_path: String,
    pub home: String,
    pub log_path: String,
}

pub struct Engine {
    pub info: EngineInfo,
    child: Child,
    pub token: String,
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl Engine {
    pub fn start() -> Result<Self, String> {
        let lfg = find_lfg()?;
        let home = lfg_home();
        let log_dir = home.join("desktop").join("logs");
        fs::create_dir_all(&log_dir).map_err(|e| format!("could not create {}: {e}", log_dir.display()))?;
        let log_path = log_dir.join("engine.log");
        let log = OpenOptions::new().create(true).append(true).open(&log_path)
            .map_err(|e| format!("could not open {}: {e}", log_path.display()))?;
        let mut header = log.try_clone().map_err(|e| e.to_string())?;
        let _ = writeln!(header, "\n--- LFG Desktop engine starting: {} ---", now_string());

        let port = free_port()?;
        let token = random_token()?;
        let mut cmd = Command::new(&lfg);
        cmd.arg("ui").arg("--desktop").arg("--no-open").arg("--port").arg(port.to_string())
            .env("LFG_DESKTOP_TOKEN", &token)
            .env("LFG_DESKTOP", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::from(log.try_clone().map_err(|e| e.to_string())?))
            .stderr(Stdio::from(log));
        #[cfg(unix)]
        unsafe {
            use std::os::unix::process::CommandExt;
            cmd.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        let child = cmd.spawn().map_err(|e| format!("could not start {}: {e}", lfg.display()))?;
        let pid = child.id();
        let mut child = child;
        let health = match wait_for_health(port, &token, Duration::from_secs(30)) {
            Ok(h) => h,
            Err(e) => {
                // Don't leave an orphan engine behind when startup fails.
                #[cfg(unix)]
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGKILL);
                }
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{e}\n\nEngine log: {}", log_path.display()));
            }
        };
        let version = health.get("version").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let info = EngineInfo {
            base_url: format!("http://127.0.0.1:{port}"),
            port,
            pid,
            version,
            lfg_path: lfg.to_string_lossy().to_string(),
            home: home.to_string_lossy().to_string(),
            log_path: log_path.to_string_lossy().to_string(),
        };
        Ok(Engine { info, child, token })
    }

    fn shutdown(&mut self) {
        if let Ok(Some(_)) = self.child.try_wait() {
            return;
        }
        #[cfg(unix)]
        unsafe {
            // Ctrl-C-like shutdown lets the Python engine stop Claude sessions and terminals cleanly.
            libc::kill(-(self.info.pid as i32), libc::SIGINT);
        }
        for _ in 0..50 {
            if let Ok(Some(_)) = self.child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        #[cfg(unix)]
        unsafe {
            libc::kill(-(self.info.pid as i32), libc::SIGKILL);
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    pub fn stop(&mut self) {
        self.shutdown();
    }
}

pub fn find_lfg() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(p) = std::env::var("LFG_DESKTOP_LFG") {
        if !p.is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }
    // Development: the source checkout this binary was built/run from.
    if let Some(p) = source_checkout_lfg() {
        candidates.push(p);
    }
    candidates.push(lfg_home().join("plugin").join("bin").join("lfg"));
    if let Some(p) = which("lfg") {
        candidates.push(p);
    }
    let mut seen = std::collections::HashSet::new();
    let mut errors = Vec::new();
    for candidate in candidates {
        if !candidate.is_file() || !seen.insert(candidate.clone()) {
            continue;
        }
        match desktop_api(&candidate) {
            Ok(api) if api >= 1 => return Ok(candidate),
            Ok(_) => errors.push(format!("{}: desktop API too old", candidate.display())),
            Err(e) => errors.push(format!("{}: {e}", candidate.display())),
        }
    }
    Err(format!(
        "No desktop-capable LFG was found. Update LFG (run ./install.sh in the source checkout), or set \
         LFG_DESKTOP_LFG=/path/to/plugin/bin/lfg. Details: {}",
        if errors.is_empty() { "no LFG executable found".to_string() } else { errors.join("; ") }
    ))
}

fn source_checkout_lfg() -> Option<PathBuf> {
    for start in [std::env::current_dir().ok(), std::env::current_exe().ok()] {
        let Some(start) = start else { continue };
        for ancestor in start.ancestors() {
            let candidate = ancestor.join("plugin").join("bin").join("lfg");
            if candidate.is_file()
                && ancestor.join("plugin").join("lib").join("lfgcore").join("desktop.py").is_file()
            {
                return Some(candidate);
            }
        }
    }
    None
}

fn desktop_api(lfg: &Path) -> Result<u64, String> {
    let out = Command::new(lfg)
        .arg("version")
        .arg("--json")
        .output()
        .map_err(|e| format!("couldn't run version: {e}"))?;
    if !out.status.success() {
        return Err("this LFG version doesn't support the desktop API".into());
    }
    let value: serde_json::Value = serde_json::from_slice(&out.stdout)
        .map_err(|_| "this LFG version doesn't support the desktop API".to_string())?;
    value
        .get("desktop_api")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| "this LFG version doesn't support the desktop API".to_string())
}

fn lfg_home() -> PathBuf {
    if let Ok(p) = std::env::var("LFG_HOME") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".lfg")
}

fn which(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|p| p.join(name))
        .find(|p| p.is_file())
}

/// The engine's address is the page's origin, and the page keeps its settings (sidebar, theme, open tabs) in
/// that origin's storage. A random port every launch meant a new, empty origin, so the app forgot everything
/// on restart. Use the same port each time (the first free one of a small fixed range), random only if all
/// of them are taken.
const STABLE_PORTS: std::ops::RangeInclusive<u16> = 47821..=47830;

fn free_port() -> Result<u16, String> {
    for p in STABLE_PORTS {
        if TcpListener::bind(("127.0.0.1", p)).is_ok() {
            return Ok(p);
        }
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}

/// Reserve a loopback port and return the listener so the caller can start the engine atomically.
#[allow(dead_code)]
pub fn reserve_port() -> Result<TcpListener, String> {
    TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    let mut f = fs::File::open("/dev/urandom").map_err(|e| e.to_string())?;
    f.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn wait_for_health(port: u16, token: &str, timeout: Duration) -> Result<serde_json::Value, String> {
    let started = Instant::now();
    let mut last = String::from("the engine didn't answer");
    while started.elapsed() < timeout {
        match http("GET", port, "/api/desktop_health", token, None, Duration::from_secs(2)) {
            Ok(body) => match serde_json::from_str::<serde_json::Value>(&body) {
                Ok(v) if v.get("ok").and_then(|x| x.as_bool()) == Some(true) => return Ok(v),
                Ok(_) => last = "the engine is up but not ready".into(),
                Err(e) => last = format!("invalid health response: {e}"),
            },
            Err(e) => last = e,
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err(format!("LFG Desktop couldn't start its local engine: {last}"))
}

pub fn post(port: u16, token: &str, path: &str, body: &str) -> Result<String, String> {
    http("POST", port, path, token, Some(body), Duration::from_secs(10))
}

pub fn get(port: u16, token: &str, path: &str) -> Result<String, String> {
    http("GET", port, path, token, None, Duration::from_secs(10))
}

fn http(method: &str, port: u16, path: &str, token: &str, body: Option<&str>,
        timeout: Duration) -> Result<String, String> {
    let mut stream = TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().map_err(|e| format!("{e}"))?,
        Duration::from_secs(2),
    ).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(timeout)).map_err(|e| e.to_string())?;
    stream.set_write_timeout(Some(timeout)).map_err(|e| e.to_string())?;
    let payload = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-LFG-Desktop: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    stream.read_to_end(&mut data).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&data);
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
        return Err(format!("engine HTTP error: {}", head.lines().next().unwrap_or("unknown")));
    }
    Ok(body.to_string())
}

fn now_string() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("{secs}")
}