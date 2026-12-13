import React, { useState } from 'react';
import { invoke } from '@forge/bridge';

interface Exception {
  id: string;
  decisionId: string;
  subjectId: string;
  reason: string;
  requestedBy: string;
  approvedBy: string;
  createdAt: string;
  expiresAt: string;
  status: 'active' | 'expired' | 'revoked';
  expiredAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  revocationReason?: string;
}

interface Decision {
  id: string;
  title: string;
}

interface ExceptionManagerProps {
  exceptions: unknown[];
  decisions: unknown[];
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
}

export function ExceptionManager({ exceptions, decisions, onRefresh, loading, error }: ExceptionManagerProps) {
  const [showGrantModal, setShowGrantModal] = useState(false);
  const [failure, setFailure] = useState('');
  const [formData, setFormData] = useState({
    decisionId: '',
    subjectId: '',
    reason: '',
    requestedBy: '',
    maxDays: 30,
  });

  if (loading) {
    return <div style={styles['loading']}>Loading exceptions...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error loading exceptions: {error}</p>
        <button onClick={onRefresh} style={styles['button']}>Retry</button>
      </div>
    );
  }

  const exceptionList = exceptions as Exception[];
  const decisionList = decisions as Decision[];

  const activeExceptions = exceptionList.filter(e => e.status === 'active');
  const expiredExceptions = exceptionList.filter(e => e.status === 'expired');
  const revokedExceptions = exceptionList.filter(e => e.status === 'revoked');

  const handleGrant = async () => {
    try {
      await invoke('grantException', formData);
      onRefresh();
      setShowGrantModal(false);
      setFormData({ decisionId: '', subjectId: '', reason: '', requestedBy: '', maxDays: 30 });
    } catch (err) {
      console.error('Failed to grant exception:', err);
      setFailure('Failed to grant exception: ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
  };

  const handleRevoke = async (exceptionId: string) => {
    
    try {
      await invoke('revokeException', { exceptionId });
      onRefresh();
    } catch (err) {
      console.error('Failed to revoke exception:', err);
      setFailure('Failed to revoke exception: ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
  };

  const handleExtend = async (exceptionId: string) => {
    const days = '14';
    if (!days) return;
    try {
      await invoke('extendException', { exceptionId, extensionDays: parseInt(days, 10) });
      onRefresh();
    } catch (err) {
      console.error('Failed to extend exception:', err);
      setFailure('Failed to extend exception: ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
  };

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <h2 style={styles['sectionTitle']}>Time-Boxed Exceptions</h2>
        <div style={styles['toolbarActions']}>
          <button onClick={onRefresh} style={styles['button']} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button onClick={() => setShowGrantModal(true)} style={styles['buttonPrimary']}>
            Grant Exception
          </button>
        </div>
      </div>

      <div style={styles['statsRow']}>
        <StatCard title="Active" value={activeExceptions.length} color="#00875a" />
        <StatCard title="Expired" value={expiredExceptions.length} color="#ff8b00" />
        <StatCard title="Revoked" value={revokedExceptions.length} color="#de350b" />
      </div>

      <div style={styles['tabContainer']}>
        <ExceptionTab
          title={`Active (${activeExceptions.length})`}
          exceptions={activeExceptions}
          decisions={decisionList}
          onRevoke={handleRevoke}
          onExtend={handleExtend}
          showActions={true}
        />
        <ExceptionTab
          title={`Expired (${expiredExceptions.length})`}
          exceptions={expiredExceptions}
          decisions={decisionList}
          onRevoke={() => {}}
          onExtend={() => {}}
          showActions={false}
        />
        <ExceptionTab
          title={`Revoked (${revokedExceptions.length})`}
          exceptions={revokedExceptions}
          decisions={decisionList}
          onRevoke={() => {}}
          onExtend={() => {}}
          showActions={false}
        />
      </div>

      {showGrantModal && (
        <Modal onClose={() => setShowGrantModal(false)} title="Grant Time-Boxed Exception">
          {failure && <p style={{ color: '#de350b' }}>{failure}</p>}
          <form onSubmit={e => { e.preventDefault(); handleGrant(); }} style={styles['form']}>
            <FormField label="Decision" required>
              <select
                value={formData.decisionId}
                onChange={e => setFormData({ ...formData, decisionId: e.target.value })}
                style={styles['select']}
              >
                <option value="">Select decision...</option>
                {decisionList.map(d => (
                  <option key={d.id} value={d.id}>{d.id} — {d.title}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Subject ID (Issue/PR)" required>
              <input
                type="text"
                value={formData.subjectId}
                onChange={e => setFormData({ ...formData, subjectId: e.target.value })}
                placeholder="e.g., ISSUE:PAY-101"
                style={styles['input']}
              />
            </FormField>
            <FormField label="Requested By" required>
              <input
                type="text"
                value={formData.requestedBy}
                onChange={e => setFormData({ ...formData, requestedBy: e.target.value })}
                placeholder="e.g., @alex-dev"
                style={styles['input']}
              />
            </FormField>
            <FormField label="Reason (min 8 chars)" required>
              <textarea
                value={formData.reason}
                onChange={e => setFormData({ ...formData, reason: e.target.value })}
                placeholder="Concrete justification for exception..."
                rows={3}
                style={styles['textarea']}
              />
            </FormField>
            <FormField label="Duration (days)" required>
              <input
                type="number"
                value={formData.maxDays}
                onChange={e => setFormData({ ...formData, maxDays: parseInt(e.target.value, 10) })}
                min={1}
                max={90}
                style={styles['input']}
              />
            </FormField>
            <div style={styles['modalActions']}>
              <button type="button" onClick={() => setShowGrantModal(false)} style={styles['buttonSecondary']}>Cancel</button>
              <button type="submit" style={styles['buttonPrimary']}>Grant Exception</button>
            </div>
          </form>
        </Modal>
      )}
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

function ExceptionTab({
  title,
  exceptions,
  decisions,
  onRevoke,
  onExtend,
  showActions,
}: {
  title: string;
  exceptions: Exception[];
  decisions: Decision[];
  onRevoke: (id: string) => void;
  onExtend: (id: string) => void;
  showActions: boolean;
}) {
  const findDecision = (id: string) => decisions.find(d => d.id === id);

  return (
    <div style={styles['tabPanel']}>
      <h3 style={styles['tabTitle']}>{title}</h3>
      {exceptions.length === 0 ? (
        <div style={styles['emptyState']}>No exceptions in this category</div>
      ) : (
        <div style={styles['list']}>
          {exceptions.map(exc => (
            <div key={exc.id} style={styles['exceptionCard']}>
              <div style={styles['exceptionHeader']}>
                <div>
                  <div style={styles['exceptionId']}><code>{exc.id}</code></div>
                  <div style={styles['exceptionDecision']}>
                    {exc.decisionId} — {findDecision(exc.decisionId)?.title || 'Unknown'}
                  </div>
                </div>
                <span style={{ ...styles['badge'], ...getStatusStyle(exc.status) }}>
                  {exc.status.toUpperCase()}
                </span>
              </div>
              <div style={styles['exceptionDetails']}>
                <div><strong>Subject:</strong> <code>{exc.subjectId}</code></div>
                <div><strong>Reason:</strong> {exc.reason}</div>
                <div><strong>Requested by:</strong> {exc.requestedBy}</div>
                <div><strong>Approved by:</strong> {exc.approvedBy}</div>
                <div><strong>Created:</strong> {new Date(exc.createdAt).toLocaleString()}</div>
                <div><strong>Expires:</strong> {new Date(exc.expiresAt).toLocaleString()}</div>
                {exc.expiredAt && <div><strong>Expired:</strong> {new Date(exc.expiredAt).toLocaleString()}</div>}
                {exc.revokedAt && <div><strong>Revoked:</strong> {new Date(exc.revokedAt).toLocaleString()} by {exc.revokedBy} — {exc.revocationReason}</div>}
              </div>
              {showActions && (
                <div style={styles['exceptionActions']}>
                  <button onClick={() => onExtend(exc.id)} style={styles['buttonSmall']}>Extend</button>
                  <button onClick={() => onRevoke(exc.id)} style={{ ...styles['buttonSmall'], ...styles['buttonDanger'] }}>Revoke</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function getStatusStyle(status: Exception['status']): React.CSSProperties {
  const statusStyles: Record<Exception['status'], React.CSSProperties> = {
    active: { background: '#e3fcef', color: '#006644' },
    expired: { background: '#fff4e6', color: '#b14c00' },
    revoked: { background: '#ffebe6', color: '#de350b' },
  };
  return statusStyles[status];
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div style={styles['formField']}>
      <label style={styles['formLabel']}>{label} {required && <span style={styles['required']}>*</span>}</label>
      {children}
    </div>
  );
}

function Modal({ onClose, title, children }: { onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <div style={styles['modalOverlay']} onClick={onClose}>
      <div style={styles['modalContent']} onClick={e => e.stopPropagation()}>
        <div style={styles['modalHeader']}>
          <h3 style={styles['modalTitle']}>{title}</h3>
          <button onClick={onClose} style={styles['modalClose']}>×</button>
        </div>
        <div style={styles['modalBody']}>{children}</div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6', flexWrap: 'wrap', gap: '12px' },
  toolbarActions: { display: 'flex', gap: '8px' },
  sectionTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  button: { padding: '8px 16px', background: '#ffffff', color: '#0052cc', border: '1px solid #0052cc', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonPrimary: { padding: '8px 16px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonSecondary: { padding: '8px 16px', background: '#ffffff', color: '#42526e', border: '1px solid #dfe1e6', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonSmall: { padding: '4px 12px', fontSize: '12px', borderRadius: '3px', cursor: 'pointer' },
  buttonDanger: { background: '#ffebe6', color: '#de350b', border: '1px solid #ff8f73' },
  statsRow: { display: 'flex', gap: '16px', padding: '16px 24px', borderBottom: '1px solid #dfe1e6', flexWrap: 'wrap' },
  statCard: { background: '#f4f5f7', borderRadius: '8px', padding: '16px', textAlign: 'center', flex: 1, minWidth: '120px' },
  statValue: { fontSize: '28px', fontWeight: 700, lineHeight: 1 },
  statTitle: { fontSize: '12px', color: '#6b778c', marginTop: '4px' },
  tabContainer: { padding: '16px 24px' },
  tabPanel: { marginBottom: '24px' },
  tabTitle: { margin: '0 0 12px 0', fontSize: '14px', fontWeight: 600, color: '#42526e' },
  list: { display: 'flex', flexDirection: 'column', gap: '12px' },
  exceptionCard: { border: '1px solid #dfe1e6', borderRadius: '8px', padding: '16px', background: '#fafafa' },
  exceptionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' },
  exceptionId: { fontSize: '13px', fontWeight: 600, color: '#172b4d', marginBottom: '4px' },
  exceptionDecision: { fontSize: '12px', color: '#6b778c' },
  badge: { padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 500 },
  exceptionDetails: { fontSize: '12px', color: '#42526e', lineHeight: 1.8 },
  exceptionActions: { display: 'flex', gap: '8px', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #dfe1e6' },
  emptyState: { padding: '24px', textAlign: 'center', color: '#6b778c' },
  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  formField: { display: 'flex', flexDirection: 'column', gap: '6px' },
  formLabel: { fontSize: '13px', fontWeight: 500, color: '#172b4d' },
  required: { color: '#de350b' },
  input: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%' },
  textarea: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%', fontFamily: 'inherit', resize: 'vertical' },
  select: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(9,30,66,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modalContent: { background: '#ffffff', borderRadius: '8px', padding: '24px', width: '100%', maxWidth: '500px', maxHeight: '90vh', overflow: 'auto', boxShadow: '0 8px 30px rgba(9,30,66,0.3)' },
  modalHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' },
  modalTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  modalClose: { background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#6b778c', lineHeight: 1 },
  modalBody: {},
  modalActions: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' },
  loading: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '24px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
};