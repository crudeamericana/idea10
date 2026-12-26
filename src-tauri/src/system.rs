use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use sysinfo::{Disks, MemoryRefreshKind, RefreshKind, System};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemProfile {
    pub os: String,
    pub arch: String,
    pub cpu_cores: usize,
    pub total_ram_gb: f64,
    pub available_ram_gb: f64,
    pub free_disk_gb: f64,
    pub is_apple_silicon: bool,
    pub gpu_name: Option<String>,
    pub vram_gb: Option<f64>,
    pub ollama_installed: bool,
    pub is_estimated: bool,
}

fn round_tenth(val: f64) -> f64 {
    (val * 10.0).round() / 10.0
}

fn bytes_to_gb(bytes: u64) -> f64 {
    round_tenth(bytes as f64 / (1024.0 * 1024.0 * 1024.0))
}

/// Parses output from `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits`.
pub fn parse_nvidia_smi_output(raw: &str) -> Option<(String, f64)> {
    let mut best: Option<(String, f64)> = None;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.splitn(2, ',');
        let name = parts.next()?.trim();
        let mem_raw = parts.next()?.trim();
        if name.is_empty() {
            continue;
        }
        let Ok(mib) = mem_raw.parse::<f64>() else {
            continue;
        };
        if !mib.is_finite() || mib <= 0.0 {
            continue;
        }
        let gib = round_tenth(mib / 1024.0);
        if best.as_ref().map(|(_, b)| gib > *b).unwrap_or(true) {
            best = Some((name.to_string(), gib));
        }
    }
    best
}

fn detect_nvidia_gpu() -> Option<(String, f64)> {
    let output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    parse_nvidia_smi_output(&text)
}

fn detect_ollama_installed() -> bool {
    if let Some(path_var) = std::env::var_os("PATH") {
        let bin_name = if cfg!(windows) { "ollama.exe" } else { "ollama" };
        for dir in std::env::split_paths(&path_var) {
            if dir.join(bin_name).is_file() {
                return true;
            }
        }
    }

    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from("/usr/local/bin/ollama"),
        PathBuf::from("/opt/homebrew/bin/ollama"),
        PathBuf::from("/usr/bin/ollama"),
        PathBuf::from("/Applications/Ollama.app"),
    ];
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".local/bin/ollama"));
    }
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        candidates.push(Path::new(&local_app).join("Programs/Ollama/ollama.exe"));
    }

    candidates.into_iter().any(|p| p.exists())
}

fn find_free_disk_gb(vault_root: Option<&Path>) -> f64 {
    let disks = Disks::new_with_refreshed_list();
    let probe = vault_root
        .map(PathBuf::from)
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/"));

    let mut best_len = 0usize;
    let mut best_avail = 0u64;
    for disk in disks.list() {
        let mount = disk.mount_point();
        if probe.starts_with(mount) {
            let len = mount.as_os_str().len();
            if len >= best_len {
                best_len = len;
                best_avail = disk.available_space();
            }
        }
    }
    if best_len == 0 {
        best_avail = disks.list().iter().map(|d| d.available_space()).max().unwrap_or(0);
    }
    bytes_to_gb(best_avail)
}

pub fn get_system_profile_impl(vault_root: Option<&Path>) -> SystemProfile {
    let mut sys = System::new_with_specifics(
        RefreshKind::nothing().with_memory(MemoryRefreshKind::everything()),
    );
    sys.refresh_memory();

    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();
    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let total_ram_gb = bytes_to_gb(sys.total_memory());
    let available_ram_gb = bytes_to_gb(sys.available_memory());
    let free_disk_gb = find_free_disk_gb(vault_root);
    let is_apple_silicon = os == "macos" && arch == "aarch64";

    let nvidia = detect_nvidia_gpu();
    let (gpu_name, vram_gb) = match nvidia {
        Some((name, vram)) => (Some(name), Some(vram)),
        None if is_apple_silicon => (Some("Apple Silicon Unified Memory".to_string()), None),
        None => (None, None),
    };

    SystemProfile {
        os,
        arch,
        cpu_cores,
        total_ram_gb,
        available_ram_gb,
        free_disk_gb,
        is_apple_silicon,
        gpu_name,
        vram_gb,
        ollama_installed: detect_ollama_installed(),
        is_estimated: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nvidia_smi_single_and_multi_gpu() {
        assert_eq!(
            parse_nvidia_smi_output("NVIDIA GeForce RTX 4090, 24564\n"),
            Some(("NVIDIA GeForce RTX 4090".to_string(), 24.0))
        );
        assert_eq!(
            parse_nvidia_smi_output("Quadro T1000, 4096\nNVIDIA A100, 40960\n"),
            Some(("NVIDIA A100".to_string(), 40.0))
        );
        assert_eq!(parse_nvidia_smi_output("invalid line\n"), None);
        assert_eq!(parse_nvidia_smi_output(""), None);
    }

    #[test]
    fn returns_sensible_host_profile() {
        let p = get_system_profile_impl(None);
        assert!(!p.os.is_empty());
        assert!(p.cpu_cores >= 1);
        assert!(p.total_ram_gb > 0.0);
        assert!(!p.is_estimated);
    }
}
