import React, { useState } from 'react';
import { DropdownItem, DropdownItemGroup } from '@atlaskit/dropdown-menu';
import { DropdownMenu } from '@atlaskit/dropdown-menu/dropdown-menu';
import { token } from '@atlaskit/tokens';
import type { UiDecision } from '../theme/styles';
import {
  buildDocxExport,
  buildJsonBlob,
  buildTxtExport,
  triggerBrowserDownload,
  type ExportPrincipalLike,
} from '../utils/export-downloads';

interface DownloadMenuProps {
  readonly label?: string | undefined;
  readonly baseFilename?: string | undefined;
  readonly decisions: readonly UiDecision[];
  readonly principals?: readonly ExportPrincipalLike[] | undefined;
  readonly isSample: boolean;
  readonly rawJson?: string | null | undefined;
  readonly loadBundle?: (() => Promise<{
    readonly rawJson: string;
    readonly decisions: readonly UiDecision[];
    readonly principals?: readonly ExportPrincipalLike[] | undefined;
    readonly exportedAt?: string | undefined;
    readonly isSample: boolean;
  }>) | undefined;
  readonly exportedAt?: string | undefined;
  readonly onError?: ((message: string) => void) | undefined;
}

export function DownloadMenu({
  label = 'Download',
  baseFilename = 'governance',
  decisions,
  principals,
  isSample,
  rawJson,
  loadBundle,
  exportedAt,
  onError,
}: DownloadMenuProps) {
  const [busyFormat, setBusyFormat] = useState<'json' | 'txt' | 'docx' | null>(null);

  const resolveData = async () => {
    if (loadBundle) {
      return loadBundle();
    }
    const fallbackJson =
      rawJson ??
      JSON.stringify(
        {
          isSample,
          exportedAt: exportedAt ?? new Date().toISOString(),
          decisions,
        },
        null,
        2,
      );
    return {
      rawJson: fallbackJson,
      decisions,
      principals,
      exportedAt,
      isSample,
    };
  };

  const handleDownload = async (format: 'json' | 'txt' | 'docx') => {
    if (busyFormat) return;
    setBusyFormat(format);
    try {
      const data = await resolveData();
      if (format === 'json') {
        triggerBrowserDownload(buildJsonBlob(data.rawJson), `${baseFilename}.json`);
      } else if (format === 'txt') {
        const text = buildTxtExport({
          rawJson: data.rawJson,
          decisions: data.decisions,
          principals: data.principals,
          exportedAt: data.exportedAt,
          isSample: data.isSample,
        });
        triggerBrowserDownload(
          new Blob([text], { type: 'text/plain;charset=utf-8' }),
          `${baseFilename}.txt`,
        );
      } else {
        const docxBlob = await buildDocxExport({
          rawJson: data.rawJson,
          decisions: data.decisions,
          principals: data.principals,
          exportedAt: data.exportedAt,
          isSample: data.isSample,
        });
        triggerBrowserDownload(docxBlob, `${baseFilename}.docx`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to build .${format} download.`;
      if (onError) onError(msg);
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <DropdownMenu
      trigger={busyFormat ? `Preparing .${busyFormat}...` : label}
      isLoading={busyFormat !== null}
    >
      <DropdownItemGroup>
        <DropdownItem
          description="Exact checksummed file for .archon-deciso/governance.json"
          onClick={() => void handleDownload('json')}
        >
          JSON (.json) — Bitbucket check
        </DropdownItem>
        <DropdownItem
          description="Readable summary without Jira account IDs"
          onClick={() => void handleDownload('txt')}
        >
          Text (.txt)
        </DropdownItem>
        <DropdownItem
          description="Formatted Word tables without Jira account IDs"
          onClick={() => void handleDownload('docx')}
        >
          Word (.docx)
        </DropdownItem>
      </DropdownItemGroup>
      <div
        style={{
          padding: '6px 12px',
          fontSize: '11px',
          color: token('color.text.subtlest'),
          borderTop: `1px solid ${token('color.border')}`,
        }}
      >
        Only .json works with the Bitbucket check.
      </div>
    </DropdownMenu>
  );
}
