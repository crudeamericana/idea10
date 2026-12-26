import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { isTauriRuntime } from './ai/transport';
import { bytesToBase64 } from './vault/bridge';

export interface SaveFileRequest {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  filterName?: string;
  extensions?: string[];
}

export async function saveExportBytes(req: SaveFileRequest): Promise<{ saved: boolean; path?: string }> {
  if (isTauriRuntime()) {
    const chosen = await save({
      defaultPath: req.filename,
      filters:
        req.filterName && req.extensions?.length
          ? [{ name: req.filterName, extensions: req.extensions }]
          : undefined,
    });
    if (!chosen) return { saved: false };
    await invoke<void>('save_export_file', {
      path: chosen,
      dataBase64: bytesToBase64(req.bytes),
    });
    return { saved: true, path: chosen };
  }

  const blob = new Blob([req.bytes.slice().buffer as ArrayBuffer], { type: req.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = req.filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
  return { saved: true, path: req.filename };
}

export async function openPrintableHtml(filename: string, html: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<string>('open_printable_html', { filename, html });
    return;
  }
  const bytes = new TextEncoder().encode(html);
  await saveExportBytes({
    filename,
    mimeType: 'text/html;charset=utf-8',
    bytes,
    filterName: 'HTML Report',
    extensions: ['html'],
  });
}
