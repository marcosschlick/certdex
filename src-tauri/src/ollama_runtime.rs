use crate::ollama::{local_endpoint, local_model};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, State};

const STATUS_EVENT: &str = "ollama-runtime-status";
const OLLAMA_RELEASE_BASE: &str = "https://github.com/ollama/ollama/releases/latest/download";
const STARTUP_POLL_ATTEMPTS: usize = 80;
const STARTUP_POLL_INTERVAL_MS: u64 = 250;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum OllamaRuntimePhase {
    Idle,
    Checking,
    DownloadingOllama,
    ExtractingOllama,
    StartingOllama,
    PullingModel,
    Ready,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct OllamaRuntimeStatus {
    pub(crate) phase: OllamaRuntimePhase,
    pub(crate) progress: Option<u8>,
    pub(crate) model: String,
    pub(crate) error: Option<String>,
}

impl OllamaRuntimeStatus {
    fn new(
        phase: OllamaRuntimePhase,
        progress: Option<u8>,
        model: String,
        error: Option<String>,
    ) -> Self {
        Self {
            phase,
            progress,
            model,
            error,
        }
    }
}

#[derive(Deserialize)]
struct TagsResponse {
    models: Vec<TagModel>,
}

#[derive(Deserialize)]
struct TagModel {
    name: String,
}

#[derive(Deserialize)]
struct PullProgressLine {
    total: Option<u64>,
    completed: Option<u64>,
    error: Option<String>,
}

#[derive(Clone)]
pub(crate) struct OllamaRuntime {
    ollama_dir: PathBuf,
    status: Arc<Mutex<OllamaRuntimeStatus>>,
    child: Arc<Mutex<Option<Child>>>,
    running: Arc<AtomicBool>,
}

struct RunningGuard(Arc<AtomicBool>);

impl Drop for RunningGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl OllamaRuntime {
    pub(crate) fn new(data_dir: PathBuf) -> Self {
        Self {
            ollama_dir: data_dir.join("ollama"),
            status: Arc::new(Mutex::new(OllamaRuntimeStatus::new(
                OllamaRuntimePhase::Idle,
                None,
                local_model(),
                None,
            ))),
            child: Arc::new(Mutex::new(None)),
            running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub(crate) fn current_status(&self) -> OllamaRuntimeStatus {
        self.status
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_else(|_| {
                OllamaRuntimeStatus::new(OllamaRuntimePhase::Idle, None, local_model(), None)
            })
    }

    pub(crate) fn start(&self, app: AppHandle) {
        if self
            .running
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        let runtime = self.clone();
        tauri::async_runtime::spawn(async move {
            let _guard = RunningGuard(runtime.running.clone());
            runtime.run_setup(app).await;
        });
    }

    pub(crate) fn shutdown(&self) {
        if let Ok(mut guard) = self.child.lock()
            && let Some(mut child) = guard.take()
        {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn publish(&self, app: &AppHandle, status: OllamaRuntimeStatus) {
        if let Ok(mut guard) = self.status.lock() {
            *guard = status.clone();
        }
        let _ = app.emit(STATUS_EVENT, &status);
    }

    async fn run_setup(&self, app: AppHandle) {
        let model = local_model();
        let tags_url = local_endpoint("tags");
        let pull_url = local_endpoint("pull");
        let emit = |phase: OllamaRuntimePhase, progress: Option<u8>, error: Option<String>| {
            self.publish(
                &app,
                OllamaRuntimeStatus::new(phase, progress, model.clone(), error),
            );
        };

        emit(OllamaRuntimePhase::Checking, None, None);

        let initial_check = match fetch_tags_status(&tags_url, &model).await {
            Ok(status) => status,
            Err(error) => {
                emit(OllamaRuntimePhase::Error, None, Some(error));
                return;
            }
        };

        let model_ready = match initial_check {
            Some(has_model) => has_model,
            None => {
                let binary = match self.ensure_binary(&emit).await {
                    Ok(path) => path,
                    Err(error) => {
                        emit(OllamaRuntimePhase::Error, None, Some(error));
                        return;
                    }
                };
                emit(OllamaRuntimePhase::StartingOllama, None, None);
                if let Err(error) = self.spawn_server(&binary) {
                    emit(OllamaRuntimePhase::Error, None, Some(error));
                    return;
                }
                match self.wait_for_server(&tags_url, &model).await {
                    Ok(has_model) => has_model,
                    Err(error) => {
                        self.shutdown();
                        emit(OllamaRuntimePhase::Error, None, Some(error));
                        return;
                    }
                }
            }
        };

        if !model_ready {
            emit(OllamaRuntimePhase::PullingModel, Some(0), None);
            let mut last_percent = Some(0u8);
            let pull_result = pull_model(&pull_url, &model, |percent| {
                if percent != last_percent {
                    last_percent = percent;
                    emit(OllamaRuntimePhase::PullingModel, percent, None);
                }
            })
            .await;
            if let Err(error) = pull_result {
                emit(OllamaRuntimePhase::Error, None, Some(error));
                return;
            }
        }

        emit(OllamaRuntimePhase::Ready, Some(100), None);
    }

    async fn ensure_binary(
        &self,
        emit: &impl Fn(OllamaRuntimePhase, Option<u8>, Option<String>),
    ) -> Result<PathBuf, String> {
        if let Some(existing) = find_ollama_binary(&self.ollama_dir, cfg!(windows)) {
            return Ok(existing);
        }
        fs::create_dir_all(&self.ollama_dir)
            .map_err(|_| "ollama_runtime.download_failed".to_string())?;
        let asset = release_asset_name(cfg!(windows));
        let url = format!("{OLLAMA_RELEASE_BASE}/{asset}");
        let archive_path = self.ollama_dir.join(format!("{asset}.download"));

        emit(OllamaRuntimePhase::DownloadingOllama, Some(0), None);
        let mut last_percent = Some(0u8);
        let download_result = download_file(&url, &archive_path, |percent| {
            if percent != last_percent {
                last_percent = percent;
                emit(OllamaRuntimePhase::DownloadingOllama, percent, None);
            }
        })
        .await;
        if let Err(error) = download_result {
            let _ = fs::remove_file(&archive_path);
            return Err(error);
        }

        emit(OllamaRuntimePhase::ExtractingOllama, None, None);
        let archive_for_extract = archive_path.clone();
        let dest_for_extract = self.ollama_dir.clone();
        let extract_result = tauri::async_runtime::spawn_blocking(move || {
            extract_archive(&archive_for_extract, &dest_for_extract)
        })
        .await
        .map_err(|_| "ollama_runtime.extract_failed".to_string())?;
        let _ = fs::remove_file(&archive_path);
        extract_result?;

        let binary = find_ollama_binary(&self.ollama_dir, cfg!(windows))
            .ok_or_else(|| "ollama_runtime.extract_failed".to_string())?;
        ensure_executable(&binary)?;
        Ok(binary)
    }

    fn spawn_server(&self, binary: &Path) -> Result<(), String> {
        let mut guard = self
            .child
            .lock()
            .map_err(|_| "ollama_runtime.start_failed".to_string())?;
        if let Some(child) = guard.as_mut()
            && child.try_wait().ok().flatten().is_none()
        {
            return Ok(());
        }
        let mut command = Command::new(binary);
        command
            .arg("serve")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if let Ok(port) = std::env::var("CERTDEX_OLLAMA_PORT")
            && let Ok(port) = port.parse::<std::num::NonZeroU16>()
        {
            command.env("OLLAMA_HOST", format!("127.0.0.1:{port}"));
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let child = command
            .spawn()
            .map_err(|_| "ollama_runtime.start_failed".to_string())?;
        *guard = Some(child);
        Ok(())
    }

    async fn wait_for_server(&self, tags_url: &str, model: &str) -> Result<bool, String> {
        for _ in 0..STARTUP_POLL_ATTEMPTS {
            if let Some(has_model) = fetch_tags_status(tags_url, model).await? {
                return Ok(has_model);
            }
            let exited = self
                .child
                .lock()
                .ok()
                .and_then(|mut guard| guard.as_mut().and_then(|child| child.try_wait().ok().flatten()))
                .is_some();
            if exited {
                return Err("ollama_runtime.start_failed".into());
            }
            tokio::time::sleep(Duration::from_millis(STARTUP_POLL_INTERVAL_MS)).await;
        }
        Err("ollama_runtime.start_failed".into())
    }
}

impl Drop for OllamaRuntime {
    fn drop(&mut self) {
        if Arc::strong_count(&self.child) == 1 {
            self.shutdown();
        }
    }
}

fn release_asset_name(is_windows: bool) -> &'static str {
    if is_windows {
        "ollama-windows-amd64.zip"
    } else {
        "ollama-linux-amd64.tgz"
    }
}

fn find_ollama_binary(ollama_dir: &Path, is_windows: bool) -> Option<PathBuf> {
    let candidates: &[&str] = if is_windows {
        &["ollama.exe", "bin/ollama.exe"]
    } else {
        &["bin/ollama", "ollama"]
    };
    candidates
        .iter()
        .map(|relative| ollama_dir.join(relative))
        .find(|path| path.is_file())
}

fn ensure_executable(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut permissions = fs::metadata(path)
            .map_err(|_| "ollama_runtime.extract_failed".to_string())?
            .permissions();
        permissions.set_mode(0o755);
        fs::set_permissions(path, permissions)
            .map_err(|_| "ollama_runtime.extract_failed".to_string())?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

fn calculate_progress(completed: u64, total: u64) -> Option<u8> {
    if total == 0 {
        return None;
    }
    Some(((completed.saturating_mul(100)) / total).min(100) as u8)
}

fn local_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| "ollama_runtime.start_failed".to_string())
}

fn download_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("certdex")
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "ollama_runtime.download_failed".to_string())
}

fn has_model(models: &[TagModel], target: &str) -> bool {
    models.iter().any(|model| {
        model.name == target
            || (!target.contains(':') && model.name == format!("{target}:latest"))
    })
}

async fn fetch_tags_status(url: &str, model: &str) -> Result<Option<bool>, String> {
    let response = match local_client()?
        .get(url)
        .timeout(Duration::from_secs(3))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) if error.is_connect() || error.is_timeout() => return Ok(None),
        Err(_) => return Ok(None),
    };
    let response = response
        .error_for_status()
        .map_err(|_| "ollama_runtime.start_failed".to_string())?;
    let tags: TagsResponse = response
        .json()
        .await
        .map_err(|_| "ollama_runtime.start_failed".to_string())?;
    Ok(Some(has_model(&tags.models, model)))
}

async fn download_file(
    url: &str,
    destination: &Path,
    mut on_progress: impl FnMut(Option<u8>),
) -> Result<(), String> {
    let mut response = download_client()?
        .get(url)
        .send()
        .await
        .map_err(|_| "ollama_runtime.download_failed".to_string())?
        .error_for_status()
        .map_err(|_| "ollama_runtime.download_failed".to_string())?;
    let total = response.content_length().unwrap_or(0);
    let mut file = fs::File::create(destination)
        .map_err(|_| "ollama_runtime.download_failed".to_string())?;
    let mut downloaded = 0u64;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "ollama_runtime.download_failed".to_string())?
    {
        file.write_all(&chunk)
            .map_err(|_| "ollama_runtime.download_failed".to_string())?;
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        on_progress(calculate_progress(downloaded, total));
    }
    file.flush()
        .map_err(|_| "ollama_runtime.download_failed".to_string())?;
    Ok(())
}

fn extract_archive(archive: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|_| "ollama_runtime.extract_failed".to_string())?;
    #[cfg(windows)]
    let status = {
        use std::os::windows::process::CommandExt;
        let system_tar = PathBuf::from(
            std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()),
        )
        .join("System32")
        .join("tar.exe");
        let tar_bin = if system_tar.is_file() {
            system_tar
        } else {
            PathBuf::from("tar")
        };
        Command::new(tar_bin)
            .arg("-xf")
            .arg(archive)
            .arg("-C")
            .arg(destination)
            .creation_flags(0x08000000)
            .status()
            .map_err(|_| "ollama_runtime.extract_failed".to_string())?
    };
    #[cfg(not(windows))]
    let status = Command::new("tar")
        .arg("-xzf")
        .arg(archive)
        .arg("-C")
        .arg(destination)
        .status()
        .map_err(|_| "ollama_runtime.extract_failed".to_string())?;
    if !status.success() {
        return Err("ollama_runtime.extract_failed".into());
    }
    Ok(())
}

fn parse_pull_line(line_bytes: &[u8]) -> Result<Option<u8>, String> {
    let line = std::str::from_utf8(line_bytes)
        .map_err(|_| "ollama_runtime.pull_failed".to_string())?
        .trim();
    if line.is_empty() {
        return Ok(None);
    }
    let parsed: PullProgressLine =
        serde_json::from_str(line).map_err(|_| "ollama_runtime.pull_failed".to_string())?;
    if parsed.error.is_some() {
        return Err("ollama_runtime.pull_failed".into());
    }
    Ok(match (parsed.completed, parsed.total) {
        (Some(completed), Some(total)) => calculate_progress(completed, total),
        _ => None,
    })
}

async fn pull_model(
    url: &str,
    model: &str,
    mut on_progress: impl FnMut(Option<u8>),
) -> Result<(), String> {
    let mut response = local_client()?
        .post(url)
        .json(&serde_json::json!({
            "name": model,
            "stream": true
        }))
        .send()
        .await
        .map_err(|_| "ollama_runtime.pull_failed".to_string())?
        .error_for_status()
        .map_err(|_| "ollama_runtime.pull_failed".to_string())?;
    let mut buffer = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "ollama_runtime.pull_failed".to_string())?
    {
        buffer.extend_from_slice(&chunk);
        let mut consumed = 0;
        while let Some(offset) = buffer[consumed..].iter().position(|&byte| byte == b'\n') {
            let end = consumed + offset;
            if let Some(percent) = parse_pull_line(&buffer[consumed..end])? {
                on_progress(Some(percent));
            }
            consumed = end + 1;
        }
        if consumed > 0 {
            buffer.drain(..consumed);
        }
    }
    if !buffer.is_empty()
        && let Some(percent) = parse_pull_line(&buffer)?
    {
        on_progress(Some(percent));
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn get_ollama_runtime_status(state: State<'_, OllamaRuntime>) -> OllamaRuntimeStatus {
    state.current_status()
}

#[tauri::command]
pub(crate) fn retry_ollama_setup(app: AppHandle, state: State<'_, OllamaRuntime>) {
    state.start(app);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pdf::create_temp_directory;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn spawn_http_server(status: &str, content_type: &str, body: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let status = status.to_string();
        let content_type = content_type.to_string();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut request = [0u8; 4096];
                let _ = stream.read(&mut request);
                let header = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&body);
            }
        });
        format!("http://{addr}")
    }

    #[test]
    fn selects_expected_release_asset_and_binary_paths() {
        assert_eq!(release_asset_name(false), "ollama-linux-amd64.tgz");
        assert_eq!(release_asset_name(true), "ollama-windows-amd64.zip");

        let root = create_temp_directory().unwrap();
        assert_eq!(find_ollama_binary(&root, false), None);
        assert_eq!(find_ollama_binary(&root, true), None);

        fs::create_dir_all(root.join("bin")).unwrap();
        let linux_bin = root.join("bin").join("ollama");
        fs::write(&linux_bin, b"bin").unwrap();
        assert_eq!(find_ollama_binary(&root, false), Some(linux_bin));

        let windows_bin = root.join("ollama.exe");
        fs::write(&windows_bin, b"exe").unwrap();
        assert_eq!(find_ollama_binary(&root, true), Some(windows_bin));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn calculates_clamped_progress_percentages() {
        assert_eq!(calculate_progress(0, 0), None);
        assert_eq!(calculate_progress(0, 100), Some(0));
        assert_eq!(calculate_progress(25, 100), Some(25));
        assert_eq!(calculate_progress(150, 100), Some(100));
    }

    #[test]
    fn parses_pull_stream_lines_for_progress_and_errors() {
        assert_eq!(parse_pull_line(b"").unwrap(), None);
        assert_eq!(
            parse_pull_line(br#"{"status":"pulling manifest"}"#).unwrap(),
            None
        );
        assert_eq!(
            parse_pull_line(br#"{"status":"downloading","completed":50,"total":200}"#).unwrap(),
            Some(25)
        );
        assert_eq!(
            parse_pull_line(br#"{"error":"pull failed"}"#).unwrap_err(),
            "ollama_runtime.pull_failed"
        );
    }

    #[cfg(unix)]
    #[test]
    fn extracts_tgz_archive_and_finds_ollama_binary() {
        let root = create_temp_directory().unwrap();
        let staging = root.join("staging");
        let dest = root.join("dest");
        fs::create_dir_all(staging.join("bin")).unwrap();
        fs::write(staging.join("bin").join("ollama"), b"#!/bin/sh\n").unwrap();
        let archive = root.join("ollama-linux-amd64.tgz");
        let status = Command::new("tar")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(&staging)
            .arg("bin/ollama")
            .status()
            .unwrap();
        assert!(status.success());

        extract_archive(&archive, &dest).unwrap();
        let binary = find_ollama_binary(&dest, false).unwrap();
        assert_eq!(binary, dest.join("bin").join("ollama"));
        ensure_executable(&binary).unwrap();

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn checks_tags_and_pulls_missing_model_with_progress() {
        tauri::async_runtime::block_on(async {
            let tags_url = spawn_http_server(
                "200 OK",
                "application/json",
                br#"{"models":[{"name":"qwen3.5:2b"}]}"#.to_vec(),
            );
            assert_eq!(
                fetch_tags_status(&tags_url, "qwen3.5:2b").await.unwrap(),
                Some(true)
            );

            let missing_tags_url = spawn_http_server(
                "200 OK",
                "application/json",
                br#"{"models":[]}"#.to_vec(),
            );
            assert_eq!(
                fetch_tags_status(&missing_tags_url, "qwen3.5:2b")
                    .await
                    .unwrap(),
                Some(false)
            );

            let pull_body = concat!(
                "{\"status\":\"pulling manifest\"}\n",
                "{\"status\":\"downloading\",\"completed\":50,\"total\":100}\n",
                "{\"status\":\"downloading\",\"completed\":100,\"total\":100}\n",
                "{\"status\":\"success\"}\n"
            )
            .as_bytes()
            .to_vec();
            let pull_url = spawn_http_server("200 OK", "application/x-ndjson", pull_body);
            let mut reported = Vec::new();
            pull_model(&pull_url, "qwen3.5:2b", |percent| {
                if let Some(value) = percent {
                    reported.push(value);
                }
            })
            .await
            .unwrap();
            assert_eq!(reported, vec![50, 100]);

            let error_pull_url = spawn_http_server(
                "200 OK",
                "application/x-ndjson",
                b"{\"error\":\"manifest not found\"}\n".to_vec(),
            );
            assert_eq!(
                pull_model(&error_pull_url, "qwen3.5:2b", |_| {})
                    .await
                    .unwrap_err(),
                "ollama_runtime.pull_failed"
            );
        });
    }
}
