import React from 'react';

interface IssueContextProps {
  context: unknown;
  loading: boolean;
  error: string | null;
}

export function IssueContext({ context, loading, error }: IssueContextProps) {
  if (loading) {
    return <div style={styles['loading']}>Loading issue context...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error loading issue context: {error}</p>
      </div>
    );
  }

  if (!context) {
    return <div style={styles['emptyState']}>No issue context available</div>;
  }

  const ctx = context as {
    issueKey: string;
    summary: string;
    description: string;
    issueType: string;
    status: string;
    assignee: string;
    labels: string[];
    components: string[];
    changedFiles: string[];
    linkedPRs: string[];
  };

  return (
    <div style={styles['container']}>
      <h3 style={styles['sectionTitle']}>Issue Context</h3>
      <div style={styles['grid']}>
        <div style={styles['field']}>
          <label style={styles['label']}>Summary</label>
          <div style={styles['value']}>{ctx.summary}</div>
        </div>
        <div style={styles['field']}>
          <label style={styles['label']}>Type</label>
          <div style={styles['value']}><span style={styles['badge']}>{ctx.issueType}</span></div>
        </div>
        <div style={styles['field']}>
          <label style={styles['label']}>Status</label>
          <div style={styles['value']}><span style={styles['badge']}>{ctx.status}</span></div>
        </div>
        <div style={styles['field']}>
          <label style={styles['label']}>Assignee</label>
          <div style={styles['value']}>{ctx.assignee}</div>
        </div>
        <div style={styles['field']}>
          <label style={styles['label']}>Labels</label>
          <div style={styles['value']}>
            {(ctx.labels ?? []).length > 0 ? (
              (ctx.labels ?? []).map(l => <span key={l} style={styles['tag']}>{l}</span>)
            ) : (
              <span style={styles['muted']}>—</span>
            )}
          </div>
        </div>
        <div style={styles['field']}>
          <label style={styles['label']}>Components</label>
          <div style={styles['value']}>
            {(ctx.components ?? []).length > 0 ? (
              (ctx.components ?? []).map(c => <span key={c} style={styles['tag']}>{c}</span>)
            ) : (
              <span style={styles['muted']}>—</span>
            )}
          </div>
        </div>
        <div style={styles['fieldFull']}>
          <label style={styles['label']}>Changed Files</label>
          <div style={styles['value']}>
            {(ctx.changedFiles ?? []).length > 0 ? (
              <ul style={styles['fileList']}>
                {(ctx.changedFiles ?? []).map(f => <li key={f} style={styles['fileItem']}><code>{f}</code></li>)}
              </ul>
            ) : (
              <span style={styles['muted']}>No changed files detected</span>
            )}
          </div>
        </div>
        <div style={styles['fieldFull']}>
          <label style={styles['label']}>Linked PRs</label>
          <div style={styles['value']}>
            {(ctx.linkedPRs ?? []).length > 0 ? (
              (ctx.linkedPRs ?? []).map(p => <span key={p} style={styles['tag']}>{p}</span>)
            ) : (
              <span style={styles['muted']}>—</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden', marginBottom: '16px' },
  sectionTitle: { margin: 0, padding: '12px 16px', fontSize: '14px', fontWeight: 600, color: '#172b4d', borderBottom: '1px solid #dfe1e6', background: '#fafafa' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '16px', padding: '16px' },
  field: { display: 'flex', flexDirection: 'column', gap: '4px' },
  fieldFull: { gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '4px' },
  label: { fontSize: '11px', fontWeight: 600, color: '#6b778c', textTransform: 'uppercase', letterSpacing: '0.5px' },
  value: { fontSize: '13px', color: '#172b4d' },
  badge: { display: 'inline-block', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 500, background: '#deebff', color: '#0052cc' },
  tag: { display: 'inline-block', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', background: '#f4f5f7', color: '#42526e', marginRight: '4px', marginBottom: '4px' },
  muted: { color: '#6b778c', fontStyle: 'italic' },
  fileList: { margin: 0, paddingLeft: '20px', listStyle: 'none' },
  fileItem: { marginBottom: '4px', fontSize: '12px' },
  loading: { padding: '24px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '16px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
  emptyState: { padding: '24px', textAlign: 'center', color: '#6b778c' },
};