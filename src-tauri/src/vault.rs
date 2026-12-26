use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

const VAULT_DIRS: [&str; 5] = ["evidence", "answers", "questionnaires", "exports", ".idea10"];
const LISTED_DIRS: [&str; 4] = ["evidence", "answers", "questionnaires", "exports"];
const TEMP_SUFFIX: &str = ".idea10.tmp";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultInitResult {
    pub vault_root: String,
    pub created_dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultFileEntry {
    pub rel_path: String,
    pub folder: String,
    pub name: String,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DetectedCloudFolder {
    pub provider: String,
    pub path: String,
}

/// Validates and resolves a relative path inside `vault_root`.
/// Rejects empty strings, null bytes, leading slashes, drive letters, `..` traversal,
/// and symlinks or paths whose canonicalized existing ancestor escapes `vault_root`.
pub fn resolve_vault_path(vault_root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() {
        return Err("Relative path must not be empty".to_string());
    }
    if rel.contains('\0') {
        return Err("Relative path must not contain null bytes".to_string());
    }
    if rel.starts_with('/') || rel.starts_with('\\') {
        return Err(format!("Absolute path is not allowed: {rel}"));
    }
    // Reject Windows-style drive prefixes like C:\ or C:foo
    let bytes = rel.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!("Drive-letter path is not allowed: {rel}"));
    }

    let normalized = rel.replace('\\', "/");
    let mut clean = PathBuf::new();
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir => {
                return Err(format!("Path traversal ('..') is not allowed: {rel}"));
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Absolute or prefixed path is not allowed: {rel}"));
            }
        }
    }

    if clean.as_os_str().is_empty() {
        return Err("Relative path resolved to empty".to_string());
    }

    let canonical_root = fs::canonicalize(vault_root)
        .map_err(|e| format!("Failed to canonicalize vault root '{}': {e}", vault_root.display()))?;
    let candidate = canonical_root.join(&clean);

    // Check symlink metadata even for broken symlinks pointing outside the vault root.
    if let Ok(meta) = fs::symlink_metadata(&candidate) {
        if meta.file_type().is_symlink() {
            let canonical_target = fs::canonicalize(&candidate).map_err(|e| {
                format!("Symlink target could not be resolved for '{rel}': {e}")
            })?;
            if !canonical_target.starts_with(&canonical_root) {
                return Err(format!("Resolved path escapes vault root: {rel}"));
            }
            return Ok(canonical_target);
        }
    }

    if candidate.exists() {
        let canonical_target = fs::canonicalize(&candidate)
            .map_err(|e| format!("Failed to canonicalize target path '{}': {e}", candidate.display()))?;
        if !canonical_target.starts_with(&canonical_root) {
            return Err(format!("Resolved path escapes vault root: {rel}"));
        }
        Ok(canonical_target)
    } else {
        let mut ancestor = candidate.as_path();
        while !ancestor.exists() {
            ancestor = ancestor
                .parent()
                .ok_or_else(|| format!("Resolved path has no valid ancestor: {rel}"))?;
        }
        let canonical_ancestor = fs::canonicalize(ancestor)
            .map_err(|e| format!("Failed to canonicalize ancestor '{}': {e}", ancestor.display()))?;
        if !canonical_ancestor.starts_with(&canonical_root) {
            return Err(format!("Resolved path escapes vault root: {rel}"));
        }
        Ok(candidate)
    }
}

/// Writes `data` atomically to `target` using a sibling `.idea10.tmp` file and rename.
pub fn atomic_write_bytes(target: &Path, data: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("Target path has no parent directory: {}", target.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create directory '{}': {e}", parent.display()))?;

    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| format!("Invalid target filename: {}", target.display()))?;
    let tmp_path = parent.join(format!(".{file_name}{TEMP_SUFFIX}"));

    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file '{}': {e}", tmp_path.display()))?;
        file.write_all(data)
            .map_err(|e| format!("Failed to write temp file '{}': {e}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync temp file '{}': {e}", tmp_path.display()))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    fs::rename(&tmp_path, target).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Failed to rename temp file to '{}': {e}", target.display())
    })
}

pub fn vault_init_impl(vault_root: &Path) -> Result<VaultInitResult, String> {
    fs::create_dir_all(vault_root)
        .map_err(|e| format!("Failed to create vault root '{}': {e}", vault_root.display()))?;
    let canonical_root = fs::canonicalize(vault_root)
        .map_err(|e| format!("Failed to resolve vault root '{}': {e}", vault_root.display()))?;

    let mut created_dirs = Vec::new();
    for dir in VAULT_DIRS {
        let path = canonical_root.join(dir);
        if !path.exists() {
            fs::create_dir_all(&path)
                .map_err(|e| format!("Failed to create vault dir '{}': {e}", path.display()))?;
            created_dirs.push(dir.to_string());
        }
    }

    Ok(VaultInitResult {
        vault_root: canonical_root.to_string_lossy().to_string(),
        created_dirs,
    })
}

fn collect_files_recursive(
    root: &Path,
    dir: &Path,
    folder: &str,
    out: &mut Vec<VaultFileEntry>,
) -> Result<(), String> {
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("Failed to read directory '{}': {e}", dir.display())),
    };

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read dir entry: {e}"))?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if name == ".idea10" || name.ends_with(TEMP_SUFFIX) || name == ".DS_Store" {
            continue;
        }

        let meta = match fs::metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };

        if meta.is_dir() {
            collect_files_recursive(root, &path, folder, out)?;
        } else if meta.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|e| format!("Failed to relativize path: {e}"))?
                .to_string_lossy()
                .replace('\\', "/");
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            out.push(VaultFileEntry {
                rel_path: rel,
                folder: folder.to_string(),
                name,
                size: meta.len(),
                modified_ms,
            });
        }
    }
    Ok(())
}

pub fn vault_list_impl(vault_root: &Path) -> Result<Vec<VaultFileEntry>, String> {
    let canonical_root = fs::canonicalize(vault_root)
        .map_err(|e| format!("Failed to canonicalize vault root '{}': {e}", vault_root.display()))?;
    let mut entries = Vec::new();

    // Include root profile.json if present.
    let profile_path = canonical_root.join("profile.json");
    if let Ok(meta) = fs::metadata(&profile_path) {
        if meta.is_file() {
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            entries.push(VaultFileEntry {
                rel_path: "profile.json".to_string(),
                folder: "root".to_string(),
                name: "profile.json".to_string(),
                size: meta.len(),
                modified_ms,
            });
        }
    }

    for folder in LISTED_DIRS {
        let dir = canonical_root.join(folder);
        if dir.is_dir() {
            collect_files_recursive(&canonical_root, &dir, folder, &mut entries)?;
        }
    }

    entries.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(entries)
}

pub fn vault_read_text_impl(vault_root: &Path, rel_path: &str) -> Result<String, String> {
    let target = resolve_vault_path(vault_root, rel_path)?;
    fs::read_to_string(&target)
        .map_err(|e| format!("Failed to read text file '{rel_path}': {e}"))
}

pub fn vault_read_binary_b64_impl(vault_root: &Path, rel_path: &str) -> Result<String, String> {
    let target = resolve_vault_path(vault_root, rel_path)?;
    let bytes =
        fs::read(&target).map_err(|e| format!("Failed to read binary file '{rel_path}': {e}"))?;
    Ok(BASE64_STANDARD.encode(&bytes))
}

pub fn vault_write_text_impl(
    vault_root: &Path,
    rel_path: &str,
    content: &str,
) -> Result<(), String> {
    let target = resolve_vault_path(vault_root, rel_path)?;
    atomic_write_bytes(&target, content.as_bytes())
}

pub fn vault_write_binary_b64_impl(
    vault_root: &Path,
    rel_path: &str,
    data_base64: &str,
) -> Result<(), String> {
    let target = resolve_vault_path(vault_root, rel_path)?;
    let bytes = BASE64_STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("Failed to decode base64 payload for '{rel_path}': {e}"))?;
    atomic_write_bytes(&target, &bytes)
}

pub fn vault_delete_file_impl(vault_root: &Path, rel_path: &str) -> Result<(), String> {
    let target = resolve_vault_path(vault_root, rel_path)?;
    if target.exists() {
        fs::remove_file(&target)
            .map_err(|e| format!("Failed to delete file '{rel_path}': {e}"))?;
    }
    Ok(())
}

pub fn vault_delete_dir_impl(vault_root: &Path, rel_path: &str) -> Result<(), String> {
    let canonical_root = fs::canonicalize(vault_root)
        .map_err(|e| format!("Failed to canonicalize vault root '{}': {e}", vault_root.display()))?;
    let target = resolve_vault_path(vault_root, rel_path)?;
    if target == canonical_root {
        return Err("Refusing to delete the vault root directory.".to_string());
    }
    if target.is_dir() {
        fs::remove_dir_all(&target)
            .map_err(|e| format!("Failed to delete directory '{rel_path}': {e}"))?;
    } else if target.exists() {
        return Err(format!("Path '{rel_path}' is not a directory."));
    }
    Ok(())
}

pub fn vault_import_source_impl(
    vault_root: &Path,
    src_path: &Path,
    dest_rel_path: Option<&str>,
) -> Result<String, String> {
    let file_name = src_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| format!("Invalid source path: {}", src_path.display()))?;
    let rel = dest_rel_path
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("evidence/{file_name}"));
    let target = resolve_vault_path(vault_root, &rel)?;
    let bytes = fs::read(src_path)
        .map_err(|e| format!("Failed to read source file '{}': {e}", src_path.display()))?;
    atomic_write_bytes(&target, &bytes)?;
    Ok(rel)
}

pub fn detect_cloud_folders_impl() -> Vec<DetectedCloudFolder> {
    let mut found = Vec::new();
    let Some(home) = dirs::home_dir() else {
        return found;
    };

    let candidates: Vec<(&str, PathBuf)> = vec![
        (
            "iCloud Drive",
            home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        ),
        ("Dropbox", home.join("Dropbox")),
        ("Google Drive", home.join("Google Drive")),
        ("Google Drive", home.join("Library/CloudStorage/GoogleDrive")),
        ("OneDrive", home.join("OneDrive")),
    ];

    for (provider, path) in candidates {
        if path.is_dir() {
            found.push(DetectedCloudFolder {
                provider: provider.to_string(),
                path: path.to_string_lossy().to_string(),
            });
        }
    }

    // Check macOS CloudStorage prefixed folders (e.g. GoogleDrive-user@..., OneDrive-Company)
    let cloud_storage = home.join("Library/CloudStorage");
    if let Ok(entries) = fs::read_dir(&cloud_storage) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let provider = if name.starts_with("GoogleDrive") {
                Some("Google Drive")
            } else if name.starts_with("OneDrive") {
                Some("OneDrive")
            } else if name.starts_with("Dropbox") {
                Some("Dropbox")
            } else {
                None
            };
            if let Some(prov) = provider {
                let path_str = p.to_string_lossy().to_string();
                if !found.iter().any(|f| f.path == path_str) {
                    found.push(DetectedCloudFolder {
                        provider: prov.to_string(),
                        path: path_str,
                    });
                }
            }
        }
    }

    found
}

pub fn default_vault_path_impl() -> String {
    let base = dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("Idea10Vault").to_string_lossy().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn initializes_vault_directories_idempotently() {
        let dir = tempdir().unwrap();
        let root = dir.path().join("vault");
        let first = vault_init_impl(&root).unwrap();
        assert_eq!(first.created_dirs.len(), 5);
        for d in VAULT_DIRS {
            assert!(root.join(d).is_dir());
        }
        let second = vault_init_impl(&root).unwrap();
        assert!(second.created_dirs.is_empty());
    }

    #[test]
    fn rejects_traversal_absolute_drive_and_null_byte_paths() {
        let dir = tempdir().unwrap();
        vault_init_impl(dir.path()).unwrap();

        let bad_paths = [
            "",
            "../secret.txt",
            "evidence/../../secret.txt",
            "/etc/passwd",
            "\\Windows\\System32\\cmd.exe",
            "C:\\Users\\test\\file.txt",
            "D:secret.json",
            "evidence/bad\0file.md",
        ];
        for p in bad_paths {
            assert!(
                resolve_vault_path(dir.path(), p).is_err(),
                "expected error for path '{p}'"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escape_outside_vault() {
        use std::os::unix::fs::symlink;

        let vault = tempdir().unwrap();
        let outside = tempdir().unwrap();
        vault_init_impl(vault.path()).unwrap();

        let outside_file = outside.path().join("secret.txt");
        fs::write(&outside_file, "top-secret").unwrap();

        let escape_link = vault.path().join("evidence/escape.txt");
        symlink(&outside_file, &escape_link).unwrap();
        assert!(resolve_vault_path(vault.path(), "evidence/escape.txt").is_err());

        let escape_dir_link = vault.path().join("evidence/escape_dir");
        symlink(outside.path(), &escape_dir_link).unwrap();
        assert!(resolve_vault_path(vault.path(), "evidence/escape_dir/new.txt").is_err());
    }

    #[test]
    fn atomic_text_and_binary_round_trip_and_list_excludes_hidden_tmp() {
        let dir = tempdir().unwrap();
        vault_init_impl(dir.path()).unwrap();

        vault_write_text_impl(dir.path(), "profile.json", "{\"name\":\"Acme\"}").unwrap();
        assert_eq!(
            vault_read_text_impl(dir.path(), "profile.json").unwrap(),
            "{\"name\":\"Acme\"}"
        );

        let raw = vec![0x50u8, 0x4B, 0x03, 0x04, 0x00, 0xFE, 0xFF];
        let b64 = BASE64_STANDARD.encode(&raw);
        vault_write_binary_b64_impl(dir.path(), "questionnaires/q1/source.xlsx", &b64).unwrap();
        let read_b64 = vault_read_binary_b64_impl(dir.path(), "questionnaires/q1/source.xlsx").unwrap();
        assert_eq!(BASE64_STANDARD.decode(read_b64).unwrap(), raw);

        // Hidden config and stale tmp must not appear in vault_list.
        vault_write_text_impl(dir.path(), ".idea10/config.json", "{}").unwrap();
        fs::write(dir.path().join("evidence/.stale.idea10.tmp"), "partial").unwrap();
        vault_write_text_impl(dir.path(), "evidence/soc2.md", "# SOC 2").unwrap();

        let list = vault_list_impl(dir.path()).unwrap();
        let rels: Vec<&str> = list.iter().map(|e| e.rel_path.as_str()).collect();
        assert!(rels.contains(&"profile.json"));
        assert!(rels.contains(&"evidence/soc2.md"));
        assert!(rels.contains(&"questionnaires/q1/source.xlsx"));
        assert!(!rels.iter().any(|r| r.contains(".idea10")));

        // Delete dir removes nested folder safely and refuses vault root.
        assert!(vault_delete_dir_impl(dir.path(), ".").is_err());
        vault_delete_dir_impl(dir.path(), "questionnaires/q1").unwrap();
        assert!(!dir.path().join("questionnaires/q1").exists());
    }
}
