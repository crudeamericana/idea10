use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use std::path::Path;
use std::process::Command;

use crate::ai_proxy::validate_endpoint_url;
use crate::vault::atomic_write_bytes;

pub fn save_export_file_impl(path: &Path, data_base64: &str) -> Result<(), String> {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return Err("Export destination path must not be empty.".to_string());
    }
    if raw.contains('\0') {
        return Err("Export destination path must not contain null bytes.".to_string());
    }

    let bytes = BASE64_STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("Failed to decode export payload: {e}"))?;

    atomic_write_bytes(path, &bytes)
}

fn spawn_os_open(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(target).spawn();

    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(target).spawn();

    #[cfg(target_os = "windows")]
    let status = Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", target])
        .spawn();

    status
        .map(|_| ())
        .map_err(|e| format!("Failed to open '{target}': {e}"))
}

pub fn open_external_url_impl(url: &str) -> Result<(), String> {
    let parsed = validate_endpoint_url(url)?;
    spawn_os_open(parsed.as_str())
}

pub fn sanitize_printable_filename(filename: &str) -> String {
    let base = Path::new(filename)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("idea10-report");
    let trimmed = base
        .strip_suffix(".html")
        .or_else(|| base.strip_suffix(".htm"))
        .or_else(|| base.strip_suffix(".HTML"))
        .or_else(|| base.strip_suffix(".HTM"))
        .unwrap_or(base);

    let mut out = String::with_capacity(trimmed.len().min(64));
    let mut prev_dash = false;
    for ch in trimmed.chars() {
        if out.len() >= 64 {
            break;
        }
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
            prev_dash = ch == '-';
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }

    let cleaned = out.trim_matches('-');
    let stem = if cleaned.is_empty() {
        "idea10-report"
    } else {
        cleaned
    };
    format!("{stem}.html")
}

pub fn open_printable_html_impl(filename: &str, html: &str) -> Result<String, String> {
    let safe_name = sanitize_printable_filename(filename);
    let dest = std::env::temp_dir().join("idea10-print").join(safe_name);
    atomic_write_bytes(&dest, html.as_bytes())?;
    let path_str = dest.to_string_lossy().to_string();
    spawn_os_open(&path_str)?;
    Ok(path_str)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn save_export_file_roundtrip_and_rejects_bad_input() {
        let dir = tempdir().unwrap();
        let target = dir.path().join("filled-questionnaire.xlsx");
        let payload = vec![0x50u8, 0x4B, 0x03, 0x04, 0x00, 0xFF];
        let encoded = BASE64_STANDARD.encode(&payload);

        save_export_file_impl(&target, &encoded).unwrap();
        assert_eq!(fs::read(&target).unwrap(), payload);

        assert!(save_export_file_impl(Path::new(""), &encoded).is_err());
        assert!(save_export_file_impl(Path::new("bad\0path.xlsx"), &encoded).is_err());
        assert!(save_export_file_impl(&target, "!!!not-base64!!!").is_err());
    }

    #[test]
    fn rejects_non_http_external_urls() {
        assert!(open_external_url_impl("file:///etc/passwd").is_err());
        assert!(open_external_url_impl("javascript:alert(1)").is_err());
        assert!(open_external_url_impl("ftp://example.com").is_err());
        assert!(open_external_url_impl("not-a-url").is_err());
    }

    #[test]
    fn sanitizes_printable_filenames_against_traversal() {
        assert_eq!(
            sanitize_printable_filename("../../etc/passwd.html"),
            "passwd.html"
        );
        assert_eq!(
            sanitize_printable_filename("Northstar Audit: Pack!?.HTML"),
            "Northstar-Audit-Pack.html"
        );
        assert_eq!(sanitize_printable_filename("!!!"), "idea10-report.html");
        let long_name = format!("{}.html", "a".repeat(120));
        let sanitized = sanitize_printable_filename(&long_name);
        assert!(sanitized.ends_with(".html"));
        assert!(sanitized.len() <= 69);
    }
}
