import React, { useEffect, useMemo, useState } from 'react';
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import EmptyState from '@atlaskit/empty-state';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  type UiDecision,
  type WorkspaceDataMode,
} from '../theme/styles';
import { presentDecisionStatus, sanitizePlainSentence } from '../utils/plain-language';
import type { DecisionHistoryEntry } from './DecisionsHistory';
import { DownloadMenu } from './DownloadMenu';
import type { ExportPrincipalLike } from '../utils/export-downloads';

interface DecisionsTabProps {
  readonly decisions: UiDecision[];
  readonly ledgerVerification: {
    readonly valid: boolean;
    readonly checkedCount: number;
    readonly brokenAtSeq?: number;
  };
  readonly domainCounts: Record<string, number>;
  readonly mode: WorkspaceDataMode;
  readonly setMode: (next: WorkspaceDataMode) => void;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refreshSignal?: number;
  readonly onSelectDecision: (decisionId: string) => void;
  readonly onCreateDecision: () => void;
}

export function DecisionsTab({
  decisions,
  ledgerVerification,
  domainCounts,
  mode,
  setMode,
  loading,
  error,
  refreshSignal = 0,
  onSelectDecision,
  onCreateDecision,
}: DecisionsTabProps) {
  const { invoke } = useForge();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [historyById, setHistoryById] = useState<Map<string, DecisionHistoryEntry>>(new Map());

  useEffect(() => {
    let active = true;
    if (mode !== 'connected') {
      setHistoryById(new Map());
      return () => {
        active = false;
      };
    }

    invoke('getDecisionsHistory', {})
      .then((res) => {
        if (!active || !Array.isArray(res)) return;
        const nextMap = new Map<string, DecisionHistoryEntry>();
        for (const item of res as DecisionHistoryEntry[]) {
          if (item && item.isSample !== true) {
            nextMap.set(item.id, item);
          }
        }
        setHistoryById(nextMap);
      })
      .catch(() => {
        if (active) {
          setHistoryById(new Map());
        }
      });

    return () => {
      active = false;
    };
  }, [invoke, mode, refreshSignal]);

  const filteredDecisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return decisions.filter((d) => {
      if (statusFilter === 'WAITING') {
        if (d.status !== 'Proposed' && d.status !== 'In Review') {
          return false;
        }
      } else if (statusFilter !== 'ALL' && d.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      const history = historyById.get(d.id);
      const linkedIssuesText = (history?.linkedIssues ?? [])
        .map((i) => `${i.issueKey} ${i.title}`)
        .join(' ');
      const linkedPrText = (history?.linkedPullRequests ?? [])
        .map((p) => `${p.subjectId} ${p.title}`)
        .join(' ');

      const haystack = [
        d.id,
        d.title,
        d.domain,
        d.statement ?? d.summary ?? '',
        d.ownerDisplayName ?? d.owner,
        ...(d.affectedServices ?? []),
        ...(d.affectedPaths ?? []),
        linkedIssuesText,
        linkedPrText,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [decisions, search, statusFilter, historyById]);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
  };

  const loadSnapshotForDownload = async () => {
    const bundle = (await invoke('exportGovernanceSnapshot', {})) as {
      isSample?: boolean;
      exportedAt?: string;
      principals?: ExportPrincipalLike[];
    };
    return {
      rawJson: JSON.stringify(bundle, null, 2),
      decisions,
      principals: bundle?.principals,
      exportedAt: bundle?.exportedAt,
      isSample: Boolean(bundle?.isSample || mode === 'demo'),
    };
  };

  const head = {
    cells: [
      { key: 'id', content: 'ID', width: 10 },
      { key: 'title', content: 'Decision', width: 32 },
      { key: 'status', content: 'Status', width: 14 },
      { key: 'applies', content: 'Applies to', width: 18 },
      { key: 'owner', content: 'Owner', width: 11 },
      { key: 'linked', content: 'Linked work', width: 15 },
      { key: 'updated', content: 'Updated', width: 10 },
    ],
  };

  const rows = filteredDecisions.map((d) => {
    const statusInfo = presentDecisionStatus(d.status);
    const isSampleRow = d.isSample === true || mode === 'demo';
    const history = historyById.get(d.id);
    const services = d.affectedServices ?? [];
    const paths = d.affectedPaths ?? [];
    const preview = sanitizePlainSentence(d.statement ?? d.summary, '');

    return {
      key: d.id,
      cells: [
        {
          key: 'id',
          content: (
            <code
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '12px',
                color: token('color.text.subtle'),
                whiteSpace: 'nowrap',
              }}
            >
              {d.id}
            </code>
          ),
        },
        {
          key: 'title',
          content: (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onSelectDecision(d.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    margin: 0,
                    color: token('color.link'),
                    fontSize: '13px',
                    fontWeight: 600,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  {d.title}
                </button>
                {isSampleRow && <Lozenge appearance="moved">SAMPLE</Lozenge>}
                {d.isRestricted && <Lozenge appearance="removed">RESTRICTED</Lozenge>}
              </div>
              {preview && (
                <div style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                  {preview}
                </div>
              )}
            </div>
          ),
        },
        {
          key: 'status',
          content: (
            <Lozenge appearance={statusInfo.appearance} isBold>
              {statusInfo.label}
            </Lozenge>
          ),
        },
        {
          key: 'applies',
          content: (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {services.length === 0 && paths.length === 0 ? (
                <span style={{ fontSize: '12px', color: token('color.text.subtlest') }}>—</span>
              ) : (
                <>
                  {services.map((svc) => (
                    <Lozenge key={svc} appearance="inprogress">
                      {svc}
                    </Lozenge>
                  ))}
                  {paths.slice(0, 2).map((p) => (
                    <code key={p} style={{ ...SHARED_STYLES['code'], fontSize: '11px' }}>
                      {p}
                    </code>
                  ))}
                  {paths.length > 2 && (
                    <span style={{ fontSize: '11px', color: token('color.text.subtlest') }}>
                      +{paths.length - 2} more
                    </span>
                  )}
                </>
              )}
            </div>
          ),
        },
        {
          key: 'owner',
          content: (
            <span style={{ fontSize: '12px', color: token('color.text') }}>
              {d.ownerDisplayName ?? d.owner}
            </span>
          ),
        },
        {
          key: 'linked',
          content: isSampleRow ? (
            <Lozenge appearance="moved">SAMPLE</Lozenge>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {(history?.linkedIssues ?? []).slice(0, 3).map((iss) => (
                <Lozenge key={iss.issueKey} appearance="default">
                  {iss.issueKey}
                </Lozenge>
              ))}
              {(history?.linkedPullRequests ?? []).slice(0, 2).map((pr) => (
                <Lozenge key={pr.subjectId} appearance="new">
                  {pr.subjectId}
                </Lozenge>
              ))}
              {(history?.linkedIssues.length ?? 0) === 0 &&
                (history?.linkedPullRequests.length ?? 0) === 0 && (
                  <span style={{ fontSize: '12px', color: token('color.text.subtlest') }}>—</span>
                )}
            </div>
          ),
        },
        {
          key: 'updated',
          content: (
            <span style={{ fontSize: '12px', color: token('color.text.subtle'), whiteSpace: 'nowrap' }}>
              {formatShortDate(d.updatedAt ?? d.date)}
            </span>
          ),
        },
      ],
    };
  });

  const domainSummaryEntries = Object.entries(domainCounts);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
      {/* Screen purpose + one primary action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: token('space.150', '12px'),
        }}
      >
        <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
          Record and find the architectural rules that apply to your services and code.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
          {decisions.length > 0 && (
            <DownloadMenu
              decisions={decisions}
              isSample={mode === 'demo'}
              loadBundle={loadSnapshotForDownload}
              baseFilename="archon-deciso-decisions"
            />
          )}
          <Button appearance="primary" onClick={onCreateDecision}>
            Create decision
          </Button>
        </div>
      </div>

      {error && (
        <SectionMessage appearance="error" title="Could not load decisions">
          <p>{error}</p>
        </SectionMessage>
      )}

      {loading && decisions.length === 0 ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: token('space.100', '8px'),
            padding: token('space.400', '32px'),
            color: token('color.text.subtle'),
          }}
        >
          <Spinner size="medium" />
          <span>Loading decisions...</span>
        </div>
      ) : decisions.length === 0 ? (
        <div className="ad-empty-wrap"><EmptyState
          header="No decisions recorded yet"
          description="Create your first architectural decision for this Jira site, or explore how Archon-Deciso works using isolated sample data."
          primaryAction={
            <Button appearance="primary" onClick={onCreateDecision}>
              Create first decision
            </Button>
          }
          secondaryAction={
            mode === 'connected' ? (
              <Button appearance="subtle" onClick={() => setMode('demo')}>
                Try with sample data
              </Button>
            ) : undefined
          }
        /></div>
      ) : (
        <>
          {/* Search and status filter */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: token('space.150', '12px'),
              alignItems: 'center',
            }}
          >
            <div style={{ flex: '1 1 280px', minWidth: '220px' }}>
              <Textfield
                aria-label="Search decisions"
                placeholder="Search by ID, title, service, path, owner, or linked issue..."
                value={search}
                onChange={(e) => setSearch((e.target as HTMLInputElement).value)}
              />
            </div>
            <div style={{ flex: '0 0 220px', minWidth: '180px' }}>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={SHARED_STYLES['select']}
              >
                <option value="ALL">All statuses</option>
                <option value="WAITING">Waiting for approval</option>
                <option value="Approved">Approved</option>
                <option value="Superseded">Superseded</option>
                <option value="Reversed">Rejected</option>
              </select>
            </div>
          </div>

          {filteredDecisions.length === 0 ? (
            <div className="ad-empty-wrap"><EmptyState
              header="No matching decisions"
              description="Clear your search or status filter to see all recorded decisions."
              primaryAction={
                <Button appearance="default" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            /></div>
          ) : (
            <div
              style={{
                background: token('elevation.surface.raised'),
                border: `1px solid ${token('color.border')}`,
                borderRadius: token('radius.small', '4px'),
                padding: token('space.100', '8px'),
                overflowX: 'auto',
              }}
            >
              <DynamicTable
                head={head}
                rows={rows}
                rowsPerPage={12}
                defaultPage={1}
                isLoading={loading}
              />
            </div>
          )}
        </>
      )}

      {/* Technical details kept collapsed by default */}
      <details
        style={{
          border: `1px solid ${token('color.border')}`,
          borderRadius: token('radius.small', '4px'),
          padding: token('space.150', '12px'),
          background: token('elevation.surface.sunken'),
          fontSize: '12px',
          color: token('color.text.subtle'),
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, color: token('color.text') }}>
          Details
        </summary>
        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div>
            Total records: {decisions.length} ({mode === 'demo' ? '[SAMPLE] sandbox' : 'Live Jira storage'})
          </div>
          <div>
            Audit chain:{' '}
            {ledgerVerification.valid
              ? `SHA-256 verified (${ledgerVerification.checkedCount} entries)`
              : `Verification alert at entry ${ledgerVerification.brokenAtSeq ?? 'unknown'}`}
          </div>
          {domainSummaryEntries.length > 0 && (
            <div>
              Domains:{' '}
              {domainSummaryEntries.map(([dom, count]) => `${dom} (${count})`).join(', ')}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
