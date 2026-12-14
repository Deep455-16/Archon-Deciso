import React, { useMemo, useState } from 'react';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiActor,
  type UiDecision,
  type UiGraphData,
} from '../theme/styles';
import { DecisionDetailModal } from './DecisionDetailModal';
import { NewDecisionModal } from './NewDecisionModal';

interface DecisionRegistryProps {
  readonly decisions: readonly UiDecision[];
  readonly graphData: UiGraphData;
  readonly actor: UiActor;
  readonly onRefresh: () => void;
  readonly loading: boolean;
  readonly error: string | null;
}

export function DecisionRegistry({
  decisions,
  graphData,
  actor,
  onRefresh,
  loading,
  error,
}: DecisionRegistryProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const domains = useMemo(
    () => [...new Set(decisions.map((d) => d.domain).filter(Boolean))].sort(),
    [decisions],
  );
  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of decisions) {
      map.set(d.owner, d.ownerDisplayName ?? d.owner);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [decisions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return decisions.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (domainFilter !== 'ALL' && d.domain !== domainFilter) return false;
      if (ownerFilter !== 'ALL' && d.owner !== ownerFilter) return false;
      if (!q) return true;
      return (
        d.id.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        (d.statement ?? d.summary ?? '').toLowerCase().includes(q) ||
        (d.affectedServices ?? []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [decisions, search, statusFilter, domainFilter, ownerFilter]);

  if (loading && decisions.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], padding: '48px', textAlign: 'center', color: THEME.textSecondary }}>
        Loading architectural decision register...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <p style={{ margin: '0 0 8px' }}>Error loading decisions: {error}</p>
        <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Decision Registry ({filtered.length} of {decisions.length})
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Authoritative architectural decisions, Gate B approval workflows, and Gate A enforcement contracts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button type="button" onClick={() => setShowNewModal(true)} style={SHARED_STYLES['btnPrimary']}>
            + New Decision
          </button>
        </div>
      </div>

      {banner && <div style={SHARED_STYLES['successBanner']}>{banner}</div>}

      {/* Search & Filters */}
      <div
        className="ad-filter-grid"
        style={SHARED_STYLES['card']}
      >
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by ID, title, statement, or service..."
          aria-label="Search decisions"
          style={SHARED_STYLES['input']}
        />
        <select
          aria-label="Filter by status"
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
          aria-label="Filter by domain"
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          style={SHARED_STYLES['select']}
        >
          <option value="ALL">All Domains</option>
          {domains.map((dom) => (
            <option key={dom} value={dom}>{dom}</option>
          ))}
        </select>
        <select
          aria-label="Filter by owner"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
          style={SHARED_STYLES['select']}
        >
          <option value="ALL">All Owners</option>
          {owners.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        {(search.trim() || statusFilter !== 'ALL' || domainFilter !== 'ALL' || ownerFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusFilter('ALL');
              setDomainFilter('ALL');
              setOwnerFilter('ALL');
            }}
            style={SHARED_STYLES['btnSecondary']}
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* Registry Table */}
      <div style={{ ...SHARED_STYLES['card'], padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ background: THEME.bgRail, borderBottom: `1px solid ${THEME.border}` }}>
              {['ID', 'Title & Services', 'Status', 'Approvals', 'Domain', 'Governance', 'Owner', 'Updated'].map((h) => (
                <th
                  key={h}
                  style={{
                    padding: '11px 14px',
                    textAlign: 'left',
                    fontSize: '11px',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: THEME.textMuted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((d) => {
              const approvalsDone = d.review?.approvals.length ?? 0;
              const quorum = d.review?.quorum ?? 1;
              return (
                <tr
                  key={d.id}
                  onClick={() => setSelectedDecisionId(d.id)}
                  style={{
                    borderBottom: `1px solid ${THEME.border}`,
                    cursor: 'pointer',
                  }}
                >
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <code style={SHARED_STYLES['code']}>{d.id}</code>
                      {d.isSample && (
                        <span style={{ ...SHARED_STYLES['badge'], background: THEME.amberSoft, color: THEME.amberText, fontSize: '10px' }}>
                          SAMPLE
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ padding: '12px 14px', maxWidth: '340px' }}>
                    <div style={{ fontWeight: 600, color: THEME.textPrimary, marginBottom: '4px' }}>
                      {d.title}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {(d.affectedServices ?? []).map((svc) => (
                        <span key={svc} style={{ ...SHARED_STYLES['badge'], background: THEME.cyanSoft, color: THEME.cyanText, fontSize: '10px' }}>
                          {svc}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                    <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(d.status) }}>
                      {d.status}
                    </span>
                  </td>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap', color: THEME.textSecondary }}>
                    {approvalsDone} / {quorum}
                  </td>
                  <td style={{ padding: '12px 14px', color: THEME.textSecondary }}>{d.domain}</td>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      <span style={{ ...SHARED_STYLES['badge'], background: THEME.codeBg, color: THEME.textSecondary }}>
                        {d.reversibility}
                      </span>
                      <span style={{ ...SHARED_STYLES['badge'], background: THEME.accentSoft, color: THEME.accentText }}>
                        {d.blastRadius}
                      </span>
                    </div>
                  </td>
                  <td style={{ padding: '12px 14px', color: THEME.textSecondary }}>
                    {d.ownerDisplayName ?? d.owner}
                  </td>
                  <td style={{ padding: '12px 14px', color: THEME.textMuted, whiteSpace: 'nowrap' }}>
                    {formatShortDate(d.updatedAt ?? d.date)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <div style={{ padding: '44px', textAlign: 'center', color: THEME.textSecondary }}>
            {decisions.length === 0 ? (
              <>
                <p style={{ margin: '0 0 12px' }}>No decisions recorded yet.</p>
                <button type="button" onClick={() => setShowNewModal(true)} style={SHARED_STYLES['btnPrimary']}>
                  + Create First Decision
                </button>
              </>
            ) : (
              'No decisions match the current search or filter criteria.'
            )}
          </div>
        )}
      </div>

      {showNewModal && (
        <NewDecisionModal
          actor={actor}
          graphData={graphData}
          onClose={() => setShowNewModal(false)}
          onCreated={(newId) => {
            setShowNewModal(false);
            setBanner(
              `Proposal ${newId} created and evaluated by Gate B. Status: In Review (requires authorized approvers).`,
            );
            onRefresh();
            if (newId) setSelectedDecisionId(newId);
          }}
        />
      )}

      {selectedDecisionId && (
        <DecisionDetailModal
          decisionId={selectedDecisionId}
          actor={actor}
          onClose={() => setSelectedDecisionId(null)}
          onUpdated={onRefresh}
        />
      )}
    </div>
  );
}
