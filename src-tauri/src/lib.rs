mod ai_proxy;
mod desktop;
mod system;
mod vault;

use ai_proxy::{execute_ai_http_request, execute_ai_http_stream, AiHttpRequest, AiHttpResponse};
use desktop::{open_external_url_impl, open_printable_html_impl, save_export_file_impl};
use serde::Serialize;
use std::path::Path;
use system::{get_system_profile_impl, SystemProfile};
use tauri::Emitter;
use vault::{
    default_vault_path_impl, detect_cloud_folders_impl, vault_delete_dir_impl,
    vault_delete_file_impl, vault_import_source_impl, vault_init_impl, vault_list_impl,
    vault_read_binary_b64_impl, vault_read_text_impl, vault_write_binary_b64_impl,
    vault_write_text_impl, DetectedCloudFolder, VaultFileEntry, VaultInitResult,
};

#[derive(Debug, Clone, Serialize)]
struct StreamChunkPayload {
    stream_id: String,
    chunk: String,
}

#[tauri::command]
fn vault_init(vault_root: String) -> Result<VaultInitResult, String> {
    vault_init_impl(Path::new(&vault_root))
}

#[tauri::command]
fn vault_list(vault_root: String) -> Result<Vec<VaultFileEntry>, String> {
    vault_list_impl(Path::new(&vault_root))
}

#[tauri::command]
fn vault_read_text(vault_root: String, rel_path: String) -> Result<String, String> {
    vault_read_text_impl(Path::new(&vault_root), &rel_path)
}

#[tauri::command]
fn vault_read_binary_b64(vault_root: String, rel_path: String) -> Result<String, String> {
    vault_read_binary_b64_impl(Path::new(&vault_root), &rel_path)
}

#[tauri::command]
fn vault_write_text(vault_root: String, rel_path: String, content: String) -> Result<(), String> {
    vault_write_text_impl(Path::new(&vault_root), &rel_path, &content)
}

#[tauri::command]
fn vault_write_binary_b64(
    vault_root: String,
    rel_path: String,
    data_base64: String,
) -> Result<(), String> {
    vault_write_binary_b64_impl(Path::new(&vault_root), &rel_path, &data_base64)
}

#[tauri::command]
fn vault_delete_file(vault_root: String, rel_path: String) -> Result<(), String> {
    vault_delete_file_impl(Path::new(&vault_root), &rel_path)
}

#[tauri::command]
fn vault_delete_dir(vault_root: String, rel_path: String) -> Result<(), String> {
    vault_delete_dir_impl(Path::new(&vault_root), &rel_path)
}

#[tauri::command]
fn vault_import_source(
    vault_root: String,
    src_path: String,
    dest_rel_path: Option<String>,
) -> Result<String, String> {
    vault_import_source_impl(
        Path::new(&vault_root),
        Path::new(&src_path),
        dest_rel_path.as_deref(),
    )
}

#[tauri::command]
fn detect_cloud_folders() -> Vec<DetectedCloudFolder> {
    detect_cloud_folders_impl()
}

#[tauri::command]
fn default_vault_path() -> String {
    default_vault_path_impl()
}

#[tauri::command]
async fn ai_http_request(req: AiHttpRequest) -> Result<AiHttpResponse, String> {
    execute_ai_http_request(req).await
}

#[tauri::command]
async fn ai_http_stream(
    app: tauri::AppHandle,
    stream_id: String,
    req: AiHttpRequest,
) -> Result<u16, String> {
    let sid = stream_id.clone();
    execute_ai_http_stream(req, move |chunk| {
        app.emit(
            "ai-stream-chunk",
            StreamChunkPayload {
                stream_id: sid.clone(),
                chunk,
            },
        )
        .map_err(|e| format!("Failed to emit stream chunk: {e}"))
    })
    .await
}

#[tauri::command]
fn get_system_profile(vault_root: Option<String>) -> SystemProfile {
    get_system_profile_impl(vault_root.as_deref().map(Path::new))
}

#[tauri::command]
fn save_export_file(path: String, data_base64: String) -> Result<(), String> {
    save_export_file_impl(Path::new(&path), &data_base64)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    open_external_url_impl(&url)
}

#[tauri::command]
fn open_printable_html(filename: String, html: String) -> Result<String, String> {
    open_printable_html_impl(&filename, &html)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            vault_init,
            vault_list,
            vault_read_text,
            vault_read_binary_b64,
            vault_write_text,
            vault_write_binary_b64,
            vault_delete_file,
            vault_delete_dir,
            vault_import_source,
            detect_cloud_folders,
            default_vault_path,
            ai_http_request,
            ai_http_stream,
            get_system_profile,
            save_export_file,
            open_external_url,
            open_printable_html,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Idea10 desktop application");
}
