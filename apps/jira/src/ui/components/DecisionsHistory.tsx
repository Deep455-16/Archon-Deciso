import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiApproverProfile,
  type UiAuditEntry,
  type UiDecision,
} from '../theme/styles';
import { ArchonLogo } from './ArchonLogo';

export interface DecisionHistoryEntry extends UiDecision {
  readonly linkedIssues: ReadonlyArray<{
    readonly issueKey: string;
    readonly title: string;
    readonly verdict: string;
    readonly projectKey?: string | undefined;
  }>;
  readonly linkedPullRequests: ReadonlyArray<{
    readonly subjectId: string;
    readonly title: string;
    readonly verdict: string;
  }>;
  readonly gateASummary: {
    readonly totalEvaluations: number;
    readonly violations: number;
    readonly conflicts: number;
    readonly aligned: number;
    readonly latestVerdict: string | null;
  };
  readonly gateBSummary: {
    readonly escalate: boolean;
    readonly routedTo: string;
    readonly contradictedDecisionIds: readonly string[];
    readonly summary: string;
  } | null;
  readonly humanApprovalStatus: {
    readonly quorum: number;
    readonly approvalsCount: number;
    readonly unresolvedObjections: number;
    readonly approverProfiles?: readonly UiApproverProfile[];
    readonly approvalProfiles?: readonly UiApproverProfile[];
  };
  readonly exceptionsCount: number;
  readonly relatedInvestigations: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly updatedAt: string;
  }>;
  readonly relatedDecisions: {
    readonly supersedes: readonly string[];
    readonly supersededBy?: string | undefined;
    readonly relatesTo: readonly string[];
    readonly conflictsWith: readonly string[];
  };
  readonly auditHistory: readonly UiAuditEntry[];
}

interface DecisionsHistoryProps {
  readonly embedded?: boolean;
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onProposeDecision: () => void;
  readonly onOpenRovo: () => void;
  readonly refreshSignal?: number;
}

export function DecisionsHistory({
  embedded = false,
  onOpenDecision,
  onProposeDecision,
  onOpenRovo,
  refreshSignal = 0,
}: DecisionsHistoryProps) {
  const { invoke } = useForge();
  const [entries, setEntries] = useState<DecisionHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [serviceFilter, setServiceFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'updated'>('newest');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await invoke('getDecisionsHistory', {});
      if (Array.isArray(res)) {
        // Double defensive guard: never render any sample record inside Decisions History
        setEntries(
          (res as DecisionHistoryEntry[]).filter((item) => item && item.isSample !== true),
        );
      } else {
        setEntries([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Decisions History.');
    } finally {
      setLoading(false);
    }
  }, [invoke]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, refreshSignal]);

  const serviceAndProjectOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const item of entries) {
      for (const svc of item.affectedServices ?? []) {
        vals.add(svc);
      }
      for (const iss of item.linkedIssues ?? []) {
        if (iss.projectKey) vals.add(`project:${iss.projectKey}`);
      }
    }
    return [...vals].sort();
  }, [entries]);

  const decisionTypeOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const item of entries) {
      vals.add(item.reversibility);
      if (item.domain) vals.add(`domain:${item.domain}`);
    }
    return [...vals].sort();
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (typeFilter !== 'ALL') {
        if (typeFilter.startsWith('domain:')) {
          if (item.domain !== typeFilter.slice(7)) return false;
        } else if (item.reversibility !== typeFilter) {
          return false;
        }
      }
      if (serviceFilter !== 'ALL') {
        if (serviceFilter.startsWith('project:')) {
          const pKey = serviceFilter.slice(8);
          if (!item.linkedIssues.some((iss) => iss.projectKey === pKey)) return false;
        } else if (!(item.affectedServices ?? []).includes(serviceFilter)) {
          return false;
        }
      }
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        (item.statement ?? '').toLowerCase().includes(q) ||
        (item.rationale ?? '').toLowerCase().includes(q) ||
        (item.affectedServices ?? []).some((s) => s.toLowerCase().includes(q)) ||
        item.linkedIssues.some((i) => i.issueKey.toLowerCase().includes(q)) ||
        item.linkedPullRequests.some((p) => p.subjectId.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'oldest') {
        return (a.createdAt ?? a.date).localeCompare(b.createdAt ?? b.date);
      }
      if (sortOrder === 'updated') {
        return (b.updatedAt ?? b.date).localeCompare(a.updatedAt ?? a.date);
      }
      return (b.createdAt ?? b.date).localeCompare(a.createdAt ?? a.date);
    });
  }, [entries, search, statusFilter, typeFilter, serviceFilter, sortOrder]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Header */}
      <div
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ArchonLogo variant="symbol" size={34} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: embedded ? '18px' : '20px',
                  fontWeight: 700,
                  color: THEME.textPrimary,
                }}
              >
                Decisions History
              </h2>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: THEME.emeraldSoft,
                  color: THEME.emeraldText,
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                }}
              >
                Connected Organisation Records · {entries.length} Persisted
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: THEME.textSecondary }}>
              Chronological audit of real architectural decisions created and evaluated through Archon-Deciso workflows. Sample fixtures are excluded.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void loadHistory()}
            disabled={loading}
            style={SHARED_STYLES['btnSecondary']}
          >
            {loading ? 'Refreshing...' : 'Refresh History'}
          </button>
          <button type="button" onClick={onProposeDecision} style={SHARED_STYLES['btnPrimary']}>
            + Propose Decision
          </button>
        </div>
      </div>

      {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}

      {/* Filter Bar */}
      <div className="ad-filter-grid" style={SHARED_STYLES['card']}>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search decisions, Jira keys, PRs, services, rationale..."
          aria-label="Search decisions history"
          style={SHARED_STYLES['input']}
        />
        <select
          aria-label="Filter history by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={SHARED_STYLES['select']}
        >
          <option value="ALL">All Statuses</option>
          <option value="In Review">In Review</option>
          <option value="Approved">Approved</option>
          <option value="Proposed">Proposed</option>
          <option value="Reversed">Reversed</option>
          <option value="Superseded">Superseded</option>
          <option value="Archived">Archived</option>
        </select>
        <select
          aria-label="Filter history by decision type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          style={SHARED_STYLES['select']}
        >
          <option value="ALL">All Types & Domains</option>
          {decisionTypeOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter history by project or service"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          style={SHARED_STYLES['select']}
        >
          <option value="ALL">All Projects & Services</option>
          {serviceAndProjectOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort decisions history chronologically"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest' | 'updated')}
          style={SHARED_STYLES['select']}
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="updated">Recently Updated</option>
        </select>
      </div>

      {/* Content */}
      {loading && entries.length === 0 ? (
        <div style={{ ...SHARED_STYLES['card'], display: 'flex', alignItems: 'center', gap: '12px', color: THEME.textSecondary }}>
          <ArchonLogo variant="symbol" size={26} />
          <span>Loading persisted Decisions History from Forge storage...</span>
        </div>
      ) : entries.length === 0 ? (
        <div
          style={{
            ...SHARED_STYLES['cardElevated'],
            padding: '28px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <ArchonLogo variant="symbol" size={44} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
            No persisted organisation decisions recorded yet
          </div>
          <p style={{ margin: 0, maxWidth: '580px', fontSize: '13px', color: THEME.textSecondary, lineHeight: 1.55 }}>
            Decisions History only displays genuine architectural decisions created, evaluated, and persisted through your connected engineering workflows. Sample fixtures are never shown here.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
            <button type="button" onClick={onProposeDecision} style={SHARED_STYLES['btnPrimary']}>
              + Propose First Decision
            </button>
            <button type="button" onClick={onOpenRovo} style={SHARED_STYLES['btnSecondary']}>
              Start Rovo Investigation
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary, fontSize: '13px' }}>
          No persisted decisions match the current filter criteria.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filtered.map((item) => {
            const isAuditOpen = expandedAuditId === item.id;
            return (
              <article
                key={item.id}
                style={{
                  ...SHARED_STYLES['cardElevated'],
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <code style={SHARED_STYLES['code']}>{item.id}</code>
                      <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(item.status) }}>
                        {item.status}
                      </span>
                      <span style={{ ...SHARED_STYLES['badge'], background: THEME.accentSoft, color: THEME.accentText }}>
                        {item.domain} · {item.reversibility}
                      </span>
                      {item.gateASummary.latestVerdict && (
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(item.gateASummary.latestVerdict) }}>
                          Gate A: {item.gateASummary.latestVerdict} ({item.gateASummary.totalEvaluations})
                        </span>
                      )}
                      {item.gateBSummary && (
                        <span
                          style={{
                            ...SHARED_STYLES['badge'],
                            background: item.gateBSummary.escalate ? THEME.amberSoft : THEME.emeraldSoft,
                            color: item.gateBSummary.escalate ? THEME.amberText : THEME.emeraldText,
                          }}
                        >
                          Gate B: {item.gateBSummary.escalate ? 'Escalated' : 'Clear'}
                        </span>
                      )}
                    </div>
                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
                      {item.title}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedAuditId(isAuditOpen ? null : item.id)}
                      style={{ ...SHARED_STYLES['btnSecondary'], padding: '5px 10px', fontSize: '12px' }}
                    >
                      {isAuditOpen ? 'Hide Audit Trail' : `Audit (${item.auditHistory.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDecision(item.id)}
                      style={{ ...SHARED_STYLES['btnPrimary'], padding: '5px 10px', fontSize: '12px' }}
                    >
                      Inspect Detail
                    </button>
                  </div>
                </div>

                <div style={{ fontSize: '13px', color: THEME.textSecondary, lineHeight: 1.55 }}>
                  <strong style={{ color: THEME.textPrimary }}>Statement:</strong> {item.statement || item.summary}
                  {item.rationale && (
                    <div style={{ marginTop: '4px' }}>
                      <strong style={{ color: THEME.textPrimary }}>Rationale:</strong> {item.rationale}
                    </div>
                  )}
                </div>

                {/* Metadata Grid */}
                <div
                  className="ad-responsive-equal-2col"
                  style={{
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    fontSize: '12px',
                  }}
                >
                  <div>
                    <div style={{ color: THEME.textMuted, fontSize: '11px' }}>Owner & Approval Quorum</div>
                    <div style={{ color: THEME.textPrimary, marginTop: '2px' }}>
                      Owner: {item.ownerDisplayName ?? item.owner} · Approvals:{' '}
                      {item.humanApprovalStatus.approvalsCount}/{item.humanApprovalStatus.quorum}
                      {item.humanApprovalStatus.unresolvedObjections > 0
                        ? ` (${item.humanApprovalStatus.unresolvedObjections} objection(s))`
                        : ''}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: THEME.textMuted, fontSize: '11px' }}>Timestamps & Blast Radius</div>
                    <div style={{ color: THEME.textPrimary, marginTop: '2px' }}>
                      Created {formatShortDate(item.createdAt ?? item.date)} · Updated{' '}
                      {formatShortDate(item.updatedAt ?? item.date)} · Blast: {item.blastRadius}
                    </div>
                  </div>
                </div>

                {/* Affected Services, Linked Jira Issues, Linked PRs & Related Investigations */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', fontSize: '11px' }}>
                  {(item.affectedServices ?? []).map((svc) => (
                    <span key={svc} style={SHARED_STYLES['code']}>
                      svc:{svc}
                    </span>
                  ))}
                  {item.linkedIssues.map((iss) => (
                    <span
                      key={iss.issueKey}
                      style={{
                        ...SHARED_STYLES['badge'],
                        ...statusBadgeStyle(iss.verdict),
                        fontSize: '11px',
                      }}
                    >
                      Jira {iss.issueKey}: {iss.verdict}
                    </span>
                  ))}
                  {item.linkedPullRequests.map((pr) => (
                    <span
                      key={pr.subjectId}
                      style={{
                        ...SHARED_STYLES['badge'],
                        ...statusBadgeStyle(pr.verdict),
                        fontSize: '11px',
                      }}
                    >
                      {pr.subjectId}: {pr.verdict}
                    </span>
                  ))}
                  {item.relatedInvestigations.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={onOpenRovo}
                      style={{
                        ...SHARED_STYLES['code'],
                        cursor: 'pointer',
                        color: THEME.cyanText,
                      }}
                    >
                      Investigation: {inv.title}
                    </button>
                  ))}
                  {item.relatedDecisions.supersedes.map((sid) => (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => onOpenDecision(sid)}
                      style={{ ...SHARED_STYLES['code'], cursor: 'pointer' }}
                    >
                      Supersedes {sid}
                    </button>
                  ))}
                  {item.relatedDecisions.supersededBy && (
                    <button
                      type="button"
                      onClick={() => onOpenDecision(item.relatedDecisions.supersededBy as string)}
                      style={{ ...SHARED_STYLES['code'], cursor: 'pointer' }}
                    >
                      Superseded by {item.relatedDecisions.supersededBy}
                    </button>
                  )}
                </div>

                {isAuditOpen && (
                  <div
                    style={{
                      borderTop: `1px solid ${THEME.border}`,
                      paddingTop: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ fontSize: '11px', fontWeight: 700, color: THEME.textMuted, textTransform: 'uppercase' }}>
                      SHA-256 Hash-Chained Audit Entries ({item.auditHistory.length})
                    </div>
                    {item.auditHistory.map((entry) => (
                      <div
                        key={entry.id}
                        style={{
                          padding: '7px 10px',
                          borderRadius: '6px',
                          background: THEME.bgInput,
                          border: `1px solid ${THEME.border}`,
                          fontSize: '11px',
                          color: THEME.textSecondary,
                        }}
                      >
                        <code style={SHARED_STYLES['code']}>{entry.action}</code> by{' '}
                        <strong style={{ color: THEME.textPrimary }}>{entry.actor}</strong> on{' '}
                        {formatShortDate(entry.timestamp)} — {entry.summary}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
