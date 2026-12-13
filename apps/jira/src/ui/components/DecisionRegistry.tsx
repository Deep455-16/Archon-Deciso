import React from 'react';

interface DecisionRegistryProps {
  decisions: unknown[];
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
}

export function DecisionRegistry({ decisions, onRefresh, loading, error }: DecisionRegistryProps) {
  if (loading) {
    return <div style={styles['loading']}>Loading decisions...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error loading decisions: {error}</p>
        <button onClick={onRefresh} style={styles['button']}>Retry</button>
      </div>
    );
  }

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <h2 style={styles['sectionTitle']}>Decision Registry ({decisions.length})</h2>
        <button onClick={onRefresh} style={styles['button']} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>
      <div style={styles['tableContainer']}>
        <table style={styles['table']}>
          <thead>
            <tr style={styles['headerRow']}>
              <th style={styles['headerCell']}>ID</th>
              <th style={styles['headerCell']}>Title</th>
              <th style={styles['headerCell']}>Status</th>
              <th style={styles['headerCell']}>Domain</th>
              <th style={styles['headerCell']}>Reversibility</th>
              <th style={styles['headerCell']}>Blast Radius</th>
              <th style={styles['headerCell']}>Owner</th>
              <th style={styles['headerCell']}>Date</th>
            </tr>
          </thead>
          <tbody>
            {decisions.map((decision, index) => {
              const d = decision as Record<string, unknown>;
              return (
                <tr key={index} style={styles['row']}>
                  <td style={styles['cell']}><code style={styles['code']}>{String(d['id'])}</code></td>
                  <td style={styles['cell']}>{String(d['title'])}</td>
                  <td style={styles['cell']}>
                    <span style={{ ...styles['badge'], ...getStatusStyle(String(d['status'])) }}>
                      {String(d['status'])}
                    </span>
                  </td>
                  <td style={styles['cell']}>{String(d['domain']) || '—'}</td>
                  <td style={styles['cell']}>
                    <span style={styles['badge']}>{String(d['reversibility'])}</span>
                  </td>
                  <td style={styles['cell']}>
                    <span style={styles['badge']}>{String(d['blastRadius'])}</span>
                  </td>
                  <td style={styles['cell']}>{String(d['owner'])}</td>
                  <td style={styles['cell']}>{String(d['date'])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {decisions.length === 0 && (
          <div style={styles['emptyState']}>
            No decisions found. Create your first decision to get started.
          </div>
        )}
      </div>
    </div>
  );
}

function getStatusStyle(status: string): React.CSSProperties {
  const styles: Record<string, React.CSSProperties> = {
    Approved: { background: '#e3fcef', color: '#006644' },
    Proposed: { background: '#fff4e6', color: '#b14c00' },
    'In Review': { background: '#deebff', color: '#0052cc' },
    Draft: { background: '#f4f5f7', color: '#42526e' },
    Superseded: { background: '#fafafa', color: '#6b778c' },
    Reversed: { background: '#ffebe6', color: '#de350b' },
    Archived: { background: '#f4f5f7', color: '#42526e' },
  };
  return styles[status] || { background: '#f4f5f7', color: '#42526e' };
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  sectionTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  button: { padding: '8px 16px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  tableContainer: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '14px' },
  headerRow: { background: '#f4f5f7' },
  headerCell: { padding: '12px 16px', textAlign: 'left', fontWeight: 600, color: '#42526e', borderBottom: '1px solid #dfe1e6', whiteSpace: 'nowrap' },
  row: { borderBottom: '1px solid #dfe1e6', transition: 'background 0.15s' },
  cell: { padding: '12px 16px', color: '#172b4d' },
  code: { fontSize: '13px', background: '#f4f5f7', padding: '2px 6px', borderRadius: '3px' },
  badge: { display: 'inline-block', padding: '2px 8px', borderRadius: '12px', fontSize: '12px', fontWeight: 500 },
  emptyState: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  loading: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '24px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
};