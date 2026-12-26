import { useEffect, useState } from 'react';
import type { ColumnMapping, ParsedSheet } from '../lib/types';
import { colIndexToLetter } from '../lib/questionnaire/exceljsCompat';
import { ModalDialog } from './ModalDialog';

interface ColumnMappingDialogProps {
  open: boolean;
  sheet: ParsedSheet | null;
  onClose: () => void;
  onApply: (sheetName: string, included: boolean, mapping: ColumnMapping) => Promise<void>;
}

const COLUMN_FIELDS: Array<{
  key: 'idCol' | 'categoryCol' | 'questionCol' | 'guidanceCol' | 'statusCol' | 'answerCol' | 'evidenceCol';
  label: string;
  required?: boolean;
}> = [
  { key: 'idCol', label: 'Control ID Column' },
  { key: 'categoryCol', label: 'Category / Domain Column' },
  { key: 'questionCol', label: 'Question Column', required: true },
  { key: 'guidanceCol', label: 'Guidance / Hint Column' },
  { key: 'statusCol', label: 'Status (Dropdown) Column' },
  { key: 'answerCol', label: 'Answer Output Column' },
  { key: 'evidenceCol', label: 'Evidence Ref Output Column' },
];

export function ColumnMappingDialog({ open, sheet, onClose, onApply }: ColumnMappingDialogProps) {
  const [headerRow, setHeaderRow] = useState(1);
  const [included, setIncluded] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [allowedText, setAllowedText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && sheet) {
      setHeaderRow(sheet.mapping.headerRow);
      setIncluded(sheet.included);
      setMapping({ ...sheet.mapping });
      setAllowedText(sheet.mapping.allowedStatuses.join(', '));
    }
  }, [open, sheet]);

  if (!sheet || !mapping) return null;

  const maxCols = Math.max(
    sheet.totalCols,
    ...sheet.previewRows.map((r) => r.cells.length),
    1
  );
  const headerPreviewCells =
    sheet.previewRows.find((r) => r.excelRow === headerRow)?.cells ?? sheet.headers;

  const colOptions = Array.from({ length: maxCols }, (_, idx) => {
    const colNum = idx + 1;
    const letter = colIndexToLetter(colNum);
    const label = (headerPreviewCells[idx] ?? '').slice(0, 32);
    return { colNum, label: label ? `${letter}: ${label}` : `Column ${letter}` };
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      const allowedStatuses = allowedText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await onApply(sheet.name, included, {
        ...mapping,
        headerRow: Math.max(1, headerRow),
        allowedStatuses,
        autoDetected: false,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      wide
      title={`Columns & Mapping — ${sheet.name}`}
      subtitle="Verify detected header row, Excel dropdown values, and output target columns. Changes re-parse live while preserving existing answers."
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || mapping.questionCol === null}
            onClick={handleSave}
          >
            {saving ? 'Applying…' : 'Apply & Re-Parse Sheet'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-[12.5px] font-medium">
            <input
              type="checkbox"
              checked={included}
              onChange={(e) => setIncluded(e.target.checked)}
            />
            Include this sheet in Auto-Fill &amp; Export
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <span style={{ color: 'var(--ink-secondary)' }}>Header Row (1-based):</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, sheet.totalRows)}
              className="input-field !w-20 !py-1 font-mono-meta"
              value={headerRow}
              onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLUMN_FIELDS.map((field) => (
            <div key={field.key}>
              <label
                htmlFor={`map-${field.key}`}
                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--ink-muted)' }}
              >
                {field.label} {field.required && '*'}
              </label>
              <select
                id={`map-${field.key}`}
                className="select-field !py-1.5 !text-[12px]"
                value={mapping[field.key] ?? ''}
                onChange={(e) =>
                  setMapping({
                    ...mapping,
                    [field.key]: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">— None —</option>
                {colOptions.map((opt) => (
                  <option key={opt.colNum} value={opt.colNum}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div>
          <label
            htmlFor="map-dropdown"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--ink-muted)' }}
          >
            Allowed Status Dropdown Values (comma-separated, auto-detected from Excel DataValidation)
          </label>
          <input
            id="map-dropdown"
            type="text"
            className="input-field !text-[12.5px]"
            placeholder="Yes, No, Partial, N/A"
            value={allowedText}
            onChange={(e) => setAllowedText(e.target.value)}
          />
        </div>

        <div>
          <div
            className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--ink-muted)' }}
          >
            Raw Sheet Preview (first {sheet.previewRows.length} rows)
          </div>
          <div
            className="max-h-[260px] overflow-auto rounded-md border"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <table className="w-full border-collapse text-left text-[11.5px]">
              <tbody>
                {sheet.previewRows.map((pr) => {
                  const isHeader = pr.excelRow === headerRow;
                  return (
                    <tr
                      key={pr.excelRow}
                      style={{
                        background: isHeader ? 'var(--accent-primary-soft)' : undefined,
                        fontWeight: isHeader ? 600 : 400,
                      }}
                    >
                      <td
                        className="font-mono-meta border-b border-r px-2 py-1 text-center"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          color: isHeader ? 'var(--accent-primary)' : 'var(--ink-muted)',
                          width: '36px',
                        }}
                      >
                        {pr.excelRow}
                      </td>
                      {Array.from({ length: Math.min(maxCols, 8) }, (_, idx) => (
                        <td
                          key={idx}
                          className="max-w-[180px] truncate border-b border-r px-2 py-1"
                          style={{ borderColor: 'var(--border-hairline)' }}
                          title={pr.cells[idx] ?? ''}
                        >
                          {pr.cells[idx] || ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
