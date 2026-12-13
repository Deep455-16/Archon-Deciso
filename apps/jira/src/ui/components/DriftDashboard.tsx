import React from 'react';

interface DriftRecord {
  id: string;
  subjectId: string;
  subjectTitle: string;
  completedAt: string;
  touchedTargets: string[];
  governingDecisionIds: string[];
  reason: 'no_recorded_check' | 'expired_exception_unremediated' | 'unresolved_violation_merged';
}

interface DriftDashboardProps {
  driftRecords: unknown[];
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
}

export function DriftDashboard({ driftRecords, onRefresh, loading, error }: DriftDashboardProps) {
  if (loading) {
    return <div style={styles['loading']}>Loading drift records...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error loading drift records: {error}</p>
        <button onClick={onRefresh} style={styles['button']}>Retry</button>
      </div>
    );
  }

  const records = driftRecords as DriftRecord[];

  const reasonLabels: Record<DriftRecord['reason'], { label: string; color: string }> = {
    no_recorded_check: { label: 'No Gate A Check', color: '#ff8b00' },
    expired_exception_unremediated: { label: 'Expired Exception', color: '#de350b' },
    unresolved_violation_merged: { label: 'Unresolved Violation', color: '#de350b' },
  };

  const stats = {
    total: records.length,
    noCheck: records.filter(r => r.reason === 'no_recorded_check').length,
    expiredException: records.filter(r => r.reason === 'expired_exception_unremediated').length,
    unresolvedViolation: records.filter(r => r.reason === 'unresolved_violation_merged').length,
  };

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <h2 style={styles['sectionTitle']}>Drift Dashboard</h2>
        <button onClick={onRefresh} style={styles['button']} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div style={styles['statsGrid']}>
        <StatCard title="Total Drift Records" value={stats.total} color="#172b4d" />
        <StatCard title="No Gate A Check" value={stats.noCheck} color="#ff8b00" />
        <StatCard title="Expired Exceptions" value={stats.expiredException} color="#de350b" />
        <StatCard title="Unresolved Violations" value={stats.unresolvedViolation} color="#de350b" />
      </div>

      <div style={styles['tableContainer']}>
        <table style={styles['table']}>
          <thead>
            <tr style={styles['headerRow']}>
              <th style={styles['headerCell']}>Subject</th>
              <th style={styles['headerCell']}>Title</th>
              <th style={styles['headerCell']}>Completed</th>
              <th style={styles['headerCell']}>Touched Targets</th>
              <th style={styles['headerCell']}>Governing Decisions</th>
              <th style={styles['headerCell']}>Reason</th>
            </tr>
          </thead>
          <tbody>
            {records.map(record => (
              <tr key={record.id} style={styles['row']}>
                <td style={styles['cell']}><code style={styles['code']}>{record.subjectId}</code></td>
                <td style={styles['cell']}>{record.subjectTitle}</td>
                <td style={styles['cell']}>{new Date(record.completedAt).toLocaleString()}</td>
                <td style={styles['cell']}>
                  <div style={styles['tagContainer']}>
                    {record.touchedTargets.map(t => (
                      <span key={t} style={styles['tag']}>{t}</span>
                    ))}
                  </div>
                </td>
                <td style={styles['cell']}>
                  <div style={styles['tagContainer']}>
                    {record.governingDecisionIds.map(d => (
                      <span key={d} style={styles['decisionTag']}>{d}</span>
                    ))}
                  </div>
                </td>
                <td style={styles['cell']}>
                  <span style={{ ...styles['badge'], background: reasonLabels[record.reason].color }}>
                    {reasonLabels[record.reason].label}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {records.length === 0 && (
          <div style={styles['emptyState']}>
            No drift detected. All changes are properly governed.
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ title, value, color }: { title: string; value: number; color: string }) {
  return (
    <div style={styles['statCard']}>
      <div style={{ ...styles['statValue'], color }}>{value}</div>
      <div style={styles['statTitle']}>{title}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  sectionTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  button: { padding: '8px 16px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  statCard: { background: '#f4f5f7', borderRadius: '8px', padding: '16px', textAlign: 'center' },
  statValue: { fontSize: '32px', fontWeight: 700, lineHeight: 1 },
  statTitle: { fontSize: '12px', color: '#6b778c', marginTop: '4px' },
  tableContainer: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '13px' },
  headerRow: { background: '#f4f5f7' },
  headerCell: { padding: '12px 16px', textAlign: 'left', fontWeight: 600, color: '#42526e', borderBottom: '1px solid #dfe1e6', whiteSpace: 'nowrap' },
  row: { borderBottom: '1px solid #dfe1e6' },
  cell: { padding: '12px 16px', color: '#172b4d', verticalAlign: 'top' },
  code: { fontSize: '12px', background: '#f4f5f7', padding: '2px 6px', borderRadius: '3px' },
  tagContainer: { display: 'flex', flexWrap: 'wrap', gap: '4px' },
  tag: { background: '#deebff', color: '#0052cc', padding: '2px 8px', borderRadius: '12px', fontSize: '11px' },
  decisionTag: { background: '#fff4e6', color: '#b14c00', padding: '2px 8px', borderRadius: '12px', fontSize: '11px' },
  badge: { display: 'inline-block', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 500, color: '#ffffff' },
  emptyState: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  loading: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '24px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
};