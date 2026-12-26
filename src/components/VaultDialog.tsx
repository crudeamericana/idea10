import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { Cloud, FolderOpen, Sparkles } from 'lucide-react';
import type { DetectedCloudFolder } from '../lib/types';
import { ModalDialog } from './ModalDialog';

interface VaultDialogProps {
  open: boolean;
  vaultRoot: string;
  isDesktop: boolean;
  onDetectCloudFolders: () => Promise<DetectedCloudFolder[]>;
  onSwitchVault: (nextPath: string) => Promise<void>;
  onLoadSampleWorkspace: () => Promise<void>;
  onClose: () => void;
}

export function VaultDialog({
  open,
  vaultRoot,
  isDesktop,
  onDetectCloudFolders,
  onSwitchVault,
  onLoadSampleWorkspace,
  onClose,
}: VaultDialogProps) {
  const [cloudFolders, setCloudFolders] = useState<DetectedCloudFolder[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && isDesktop) {
      void onDetectCloudFolders().then(setCloudFolders);
    }
  }, [open, isDesktop, onDetectCloudFolders]);

  const handleChooseFolder = async () => {
    if (!isDesktop) return;
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked === 'string' && picked.trim()) {
      setBusy(true);
      try {
        await onSwitchVault(picked);
        onClose();
      } finally {
        setBusy(false);
      }
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Local Plain-File Vault"
      subtitle="Zero proprietary database. Your policies, Answer Bank, and untouched Excel files stay directly on disk."
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-4">
        <div
          className="rounded-md border p-3"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          <div className="text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
            Active Vault Location
          </div>
          <div className="font-mono-meta mt-1 break-all text-[12px]">{vaultRoot}</div>
          {isDesktop && (
            <button
              type="button"
              className="btn btn-sm mt-3"
              disabled={busy}
              onClick={handleChooseFolder}
            >
              <FolderOpen size={13} />
              Choose Different Folder…
            </button>
          )}
        </div>

        {cloudFolders.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              BYO Cloud Sync Folders Detected
            </div>
            {cloudFolders.map((cf) => (
              <div
                key={cf.path}
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-[12px]"
                style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Cloud size={13} style={{ color: 'var(--accent-primary)' }} />
                    {cf.provider}
                  </div>
                  <div className="font-mono-meta truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {cf.path}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm shrink-0"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onSwitchVault(`${cf.path}/Idea10Vault`);
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Use Folder
                </button>
              </div>
            ))}
          </div>
        )}

        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-subtle)' }}
        >
          <div className="text-[12px]">
            <strong>Reset / Load Sample Enterprise Workspace</strong>
            <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
              Seeds Northstar Financial&apos;s multi-sheet SIG Lite `.xlsx`, Acme Cloud Corp profile, 3 policy docs, and 6 bank entries.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onLoadSampleWorkspace();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Sparkles size={13} />
            Load Sample
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
