import { invoke } from '@tauri-apps/api/core';
import type { DetectedCloudFolder, SystemProfile, VaultFileEntry } from '../types';
import { isTauriRuntime } from '../ai/transport';
import { APP_BRAND } from '../brand';

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

const TEXT_PREFIX = `${APP_BRAND.slug}:vault:text:`;
const IDB_NAME = `${APP_BRAND.slug}-browser-vault`;
const IDB_STORE = 'binaries';

const memoryText = new Map<string, string>();
const memoryBinary = new Map<string, Uint8Array>();

function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key: string): Promise<Uint8Array | null> {
  if (!idbAvailable()) {
    return memoryBinary.get(key) ?? null;
  }
  try {
    const db = await openIdb();
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const res = req.result;
        if (!res) resolve(null);
        else if (res instanceof Uint8Array) resolve(res);
        else if (res instanceof ArrayBuffer) resolve(new Uint8Array(res));
        else resolve(null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return memoryBinary.get(key) ?? null;
  }
}

async function idbPut(key: string, bytes: Uint8Array): Promise<void> {
  memoryBinary.set(key, bytes.slice());
  if (!idbAvailable()) return;
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes.slice(), key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Keep in-memory copy as fallback.
  }
}

async function idbDelete(key: string): Promise<void> {
  memoryBinary.delete(key);
  if (!idbAvailable()) return;
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB delete errors.
  }
}

async function idbListKeys(prefix: string): Promise<string[]> {
  const keys = new Set<string>();
  for (const k of memoryBinary.keys()) {
    if (k.startsWith(prefix)) keys.add(k);
  }
  if (!idbAvailable()) return Array.from(keys);
  try {
    const db = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAllKeys();
      req.onsuccess = () => {
        for (const k of req.result ?? []) {
          if (typeof k === 'string' && k.startsWith(prefix)) keys.add(k);
        }
        resolve();
      };
      req.onerror = () => resolve();
    });
  } catch {
    // Return in-memory keys only.
  }
  return Array.from(keys);
}

function lsGet(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    }
  } catch {
    // Fallback to memoryText
  }
  return memoryText.get(key) ?? null;
}

function lsSet(key: string, value: string): void {
  memoryText.set(key, value);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore quota errors; keep memoryText copy.
  }
}

function lsDelete(key: string): void {
  memoryText.delete(key);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore.
  }
}

function lsKeys(prefix: string): string[] {
  const set = new Set<string>();
  for (const k of memoryText.keys()) if (k.startsWith(prefix)) set.add(k);
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) set.add(k);
      }
    }
  } catch {
    // Ignore.
  }
  return Array.from(set);
}

export interface VaultBridge {
  readonly isDesktop: boolean;
  defaultVaultPath(): Promise<string>;
  initVault(vaultRoot: string): Promise<string>;
  listFiles(vaultRoot: string): Promise<VaultFileEntry[]>;
  readText(vaultRoot: string, relPath: string): Promise<string | null>;
  writeText(vaultRoot: string, relPath: string, content: string): Promise<void>;
  readBinary(vaultRoot: string, relPath: string): Promise<Uint8Array | null>;
  writeBinary(vaultRoot: string, relPath: string, bytes: Uint8Array): Promise<void>;
  deleteFile(vaultRoot: string, relPath: string): Promise<void>;
  deleteDir(vaultRoot: string, relPath: string): Promise<void>;
  detectCloudFolders(): Promise<DetectedCloudFolder[]>;
  getSystemProfile(vaultRoot?: string): Promise<SystemProfile>;
}

export function createVaultBridge(): VaultBridge {
  if (isTauriRuntime()) {
    return {
      isDesktop: true,
      defaultVaultPath: () => invoke<string>('default_vault_path'),
      initVault: async (vaultRoot) => {
        const res = await invoke<{ vault_root: string }>('vault_init', { vaultRoot });
        return res.vault_root;
      },
      listFiles: (vaultRoot) => invoke<VaultFileEntry[]>('vault_list', { vaultRoot }),
      readText: async (vaultRoot, relPath) => {
        try {
          return await invoke<string>('vault_read_text', { vaultRoot, relPath });
        } catch {
          return null;
        }
      },
      writeText: (vaultRoot, relPath, content) =>
        invoke<void>('vault_write_text', { vaultRoot, relPath, content }),
      readBinary: async (vaultRoot, relPath) => {
        try {
          const b64 = await invoke<string>('vault_read_binary_b64', { vaultRoot, relPath });
          return base64ToBytes(b64);
        } catch {
          return null;
        }
      },
      writeBinary: (vaultRoot, relPath, bytes) =>
        invoke<void>('vault_write_binary_b64', {
          vaultRoot,
          relPath,
          dataBase64: bytesToBase64(bytes),
        }),
      deleteFile: (vaultRoot, relPath) =>
        invoke<void>('vault_delete_file', { vaultRoot, relPath }),
      deleteDir: (vaultRoot, relPath) =>
        invoke<void>('vault_delete_dir', { vaultRoot, relPath }),
      detectCloudFolders: () => invoke<DetectedCloudFolder[]>('detect_cloud_folders'),
      getSystemProfile: (vaultRoot) =>
        invoke<SystemProfile>('get_system_profile', { vaultRoot: vaultRoot ?? null }),
    };
  }

  return {
    isDesktop: false,
    defaultVaultPath: async () => `browser://${APP_BRAND.defaultVaultFolder}`,
    initVault: async (vaultRoot) => vaultRoot,
    listFiles: async (vaultRoot) => {
      const textPref = `${TEXT_PREFIX}${vaultRoot}::`;
      const binPref = `${vaultRoot}::`;
      const seen = new Map<string, VaultFileEntry>();
      for (const k of lsKeys(textPref)) {
        const rel = k.slice(textPref.length);
        if (rel.startsWith(`${APP_BRAND.vaultHiddenDir}/`)) continue;
        const val = lsGet(k) ?? '';
        seen.set(rel, {
          rel_path: rel,
          folder: rel.includes('/') ? rel.split('/')[0] : 'root',
          name: rel.split('/').pop() ?? rel,
          size: val.length,
          modified_ms: Date.now(),
        });
      }
      for (const k of await idbListKeys(binPref)) {
        const rel = k.slice(binPref.length);
        if (rel.startsWith(`${APP_BRAND.vaultHiddenDir}/`)) continue;
        const data = await idbGet(k);
        seen.set(rel, {
          rel_path: rel,
          folder: rel.includes('/') ? rel.split('/')[0] : 'root',
          name: rel.split('/').pop() ?? rel,
          size: data?.byteLength ?? 0,
          modified_ms: Date.now(),
        });
      }
      return Array.from(seen.values()).sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    },
    readText: async (vaultRoot, relPath) => lsGet(`${TEXT_PREFIX}${vaultRoot}::${relPath}`),
    writeText: async (vaultRoot, relPath, content) =>
      lsSet(`${TEXT_PREFIX}${vaultRoot}::${relPath}`, content),
    readBinary: async (vaultRoot, relPath) => idbGet(`${vaultRoot}::${relPath}`),
    writeBinary: async (vaultRoot, relPath, bytes) => idbPut(`${vaultRoot}::${relPath}`, bytes),
    deleteFile: async (vaultRoot, relPath) => {
      lsDelete(`${TEXT_PREFIX}${vaultRoot}::${relPath}`);
      await idbDelete(`${vaultRoot}::${relPath}`);
    },
    deleteDir: async (vaultRoot, relPath) => {
      const cleanPrefix = relPath.replace(/\/+$/, '') + '/';
      const textPref = `${TEXT_PREFIX}${vaultRoot}::${cleanPrefix}`;
      for (const k of lsKeys(textPref)) lsDelete(k);
      for (const k of await idbListKeys(`${vaultRoot}::${cleanPrefix}`)) {
        await idbDelete(k);
      }
    },
    detectCloudFolders: async () => [],
    getSystemProfile: async () => ({
      os: 'browser',
      arch: 'web',
      cpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
      totalRamGb:
        typeof navigator !== 'undefined' && 'deviceMemory' in navigator
          ? Number((navigator as { deviceMemory?: number }).deviceMemory || 8)
          : 8,
      availableRamGb: 4,
      freeDiskGb: 50,
      isAppleSilicon:
        typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent || ''),
      gpuName: null,
      vramGb: null,
      ollamaInstalled: false,
      isEstimated: true,
    }),
  };
}
