import React, { useState } from 'react';
import { invoke } from '@forge/bridge';

interface DecisionRegistryProps {
  decisions: unknown[];
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
}

export function DecisionRegistry({ decisions, onRefresh, loading, error }: DecisionRegistryProps) {
  const [showNewDecision, setShowNewDecision] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    id: '',
    title: '',
    summary: '',
    domain: '',
    owner: '',
    reversibility: 'unknown' as 'two-way-door' | 'one-way-door' | 'unknown',
    blastRadius: 'team' as 'component' | 'org' | 'team' | 'cross-team',
    approvers: '' as string,
    constraints: [] as Array<{ id: string; type: 'forbid' | 'require'; target: string; rule: string; severity: string; pattern?: string }>,
    affects: [] as Array<{ type: 'path' | 'entity' | 'package'; pattern: string; negate?: boolean }>,
  });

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

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.id.trim()) errors.id = 'Decision ID is required';
    if (!formData.title.trim()) errors.title = 'Title is required';
    if (!formData.summary.trim()) errors.summary = 'Summary/statement is required';
    if (!formData.domain.trim()) errors.domain = 'Domain is required';
    if (!formData.owner.trim()) errors.owner = 'Owner is required';
    if (formData.constraints.length === 0) errors.constraints = 'At least one constraint is required';
    if (formData.approvers.trim() === '') errors.approvers = 'At least one approver is required';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const approvers = formData.approvers.split(',').map(a => a.trim()).filter(Boolean);
      const constraints = formData.constraints.map(c => ({
        id: c.id,
        type: c.type,
        target: c.target,
        rule: c.rule,
        severity: c.severity,
        pattern: c.pattern,
      }));
      await invoke('proposeDecision', {
        id: formData.id.trim(),
        title: formData.title.trim(),
        summary: formData.summary.trim(),
        domain: formData.domain.trim(),
        reversibility: formData.reversibility,
        blastRadius: formData.blastRadius,
        owner: formData.owner.trim(),
        approvers,
        affects: formData.affects,
        constraints,
      });
      onRefresh();
      setShowNewDecision(false);
      setFormData({
        id: '', title: '', summary: '', domain: '', owner: '',
        reversibility: 'unknown', blastRadius: 'team', approvers: '',
        constraints: [], affects: [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create decision';
      setFormErrors({ submit: message });
    } finally {
      setSubmitting(false);
    }
  };

  const addConstraint = () => {
    const newId = `CONST-${formData.constraints.length + 1}`;
    setFormData(prev => ({
      ...prev,
      constraints: [...prev.constraints, { id: newId, type: 'forbid', target: '', rule: '', severity: 'error', pattern: '' }],
    }));
  };

  const removeConstraint = (index: number) => {
    setFormData(prev => ({
      ...prev,
      constraints: prev.constraints.filter((_, i) => i !== index),
    }));
  };

  const updateConstraint = (index: number, field: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      constraints: prev.constraints.map((c, i) => i === index ? { ...c, [field]: value } : c),
    }));
  };

  const addAffect = () => {
    setFormData(prev => ({
      ...prev,
      affects: [...prev.affects, { type: 'path', pattern: '', negate: false }],
    }));
  };

  const removeAffect = (index: number) => {
    setFormData(prev => ({
      ...prev,
      affects: prev.affects.filter((_, i) => i !== index),
    }));
  };

  const updateAffect = (index: number, field: string, value: string | boolean) => {
    setFormData(prev => ({
      ...prev,
      affects: prev.affects.map((a, i) => i === index ? { ...a, [field]: value } : a),
    }));
  };

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <h2 style={styles['sectionTitle']}>Decision Registry ({decisions.length})</h2>
        <div style={styles['toolbarActions']}>
          <button onClick={onRefresh} style={styles['button']} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button onClick={() => setShowNewDecision(true)} style={styles['buttonPrimary']}>
            New Decision
          </button>
        </div>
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

      {showNewDecision && (
        <Modal onClose={() => setShowNewDecision(false)} title="New Decision">
          <form onSubmit={handleSubmit} style={styles['form']}>
            {formErrors.submit && <div style={styles['formError']}>{formErrors.submit}</div>}

            <FormField label="Decision ID" required error={formErrors.id}>
              <input
                type="text"
                value={formData.id}
                onChange={e => setFormData({ ...formData, id: e.target.value.toUpperCase() })}
                placeholder="DEC-001"
                style={styles['input']}
              />
            </FormField>

            <FormField label="Title" required error={formErrors.title}>
              <input
                type="text"
                value={formData.title}
                onChange={e => setFormData({ ...formData, title: e.target.value })}
                placeholder="Brief title for the decision"
                style={styles['input']}
              />
            </FormField>

            <FormField label="Statement / Summary" required error={formErrors.summary}>
              <textarea
                value={formData.summary}
                onChange={e => setFormData({ ...formData, summary: e.target.value })}
                placeholder="Full decision statement..."
                rows={4}
                style={styles['textarea']}
              />
            </FormField>

            <div style={styles['formRow']}>
              <FormField label="Domain" required error={formErrors.domain}>
                <input
                  type="text"
                  value={formData.domain}
                  onChange={e => setFormData({ ...formData, domain: e.target.value })}
                  placeholder="e.g., payments, auth, infrastructure"
                  style={styles['input']}
                />
              </FormField>
              <FormField label="Owner" required error={formErrors.owner}>
                <input
                  type="text"
                  value={formData.owner}
                  onChange={e => setFormData({ ...formData, owner: e.target.value })}
                  placeholder="e.g., @alex-dev or team:backend"
                  style={styles['input']}
                />
              </FormField>
            </div>

            <div style={styles['formRow']}>
              <FormField label="Reversibility" required>
                <select
                  value={formData.reversibility}
                  onChange={e => setFormData({ ...formData, reversibility: e.target.value as 'two-way-door' | 'one-way-door' | 'unknown' })}
                  style={styles['select']}
                >
                  <option value="unknown">Unknown</option>
                  <option value="two-way-door">Two-way door (reversible)</option>
                  <option value="one-way-door">One-way door (irreversible)</option>
                </select>
              </FormField>
              <FormField label="Blast Radius" required>
                <select
                  value={formData.blastRadius}
                  onChange={e => setFormData({ ...formData, blastRadius: e.target.value as 'component' | 'org' | 'team' | 'cross-team' })}
                  style={styles['select']}
                >
                  <option value="component">Component</option>
                  <option value="team">Team</option>
                  <option value="cross-team">Cross-team</option>
                  <option value="org">Organization</option>
                </select>
              </FormField>
            </div>

            <FormField label="Approvers (comma-separated Jira accountIds)" required error={formErrors.approvers}>
              <input
                type="text"
                value={formData.approvers}
                onChange={e => setFormData({ ...formData, approvers: e.target.value })}
                placeholder="account-id-1, account-id-2"
                style={styles['input']}
              />
              <small style={styles['helpText']}>Enter Jira account IDs (e.g., 5b10ac8d82e05b22cc7d4ef5). These users will be registered as authorized approvers.</small>
            </FormField>

            <div style={styles['sectionHeader']}>
              <h4 style={styles['subsectionTitle']}>Constraints</h4>
              <button type="button" onClick={addConstraint} style={styles['buttonSmall']}>Add Constraint</button>
            </div>
            {formErrors.constraints && <div style={styles['formError']}>{formErrors.constraints}</div>}
            {formData.constraints.map((constraint, index) => (
              <div key={index} style={styles['constraintRow']}>
                <select
                  value={constraint.type}
                  onChange={e => updateConstraint(index, 'type', e.target.value)}
                  style={styles['selectSmall']}
                >
                  <option value="forbid">Forbid</option>
                  <option value="require">Require</option>
                </select>
                <input
                  type="text"
                  value={constraint.target}
                  onChange={e => updateConstraint(index, 'target', e.target.value)}
                  placeholder="Target (package/tech/path/practice)"
                  style={styles['inputSmall']}
                />
                <input
                  type="text"
                  value={constraint.rule}
                  onChange={e => updateConstraint(index, 'rule', e.target.value)}
                  placeholder="Rule / pattern"
                  style={styles['inputSmall']}
                />
                <input
                  type="text"
                  value={constraint.pattern || ''}
                  onChange={e => updateConstraint(index, 'pattern', e.target.value)}
                  placeholder="Optional: package pattern or path glob"
                  style={styles['inputSmall']}
                />
                <select
                  value={constraint.severity}
                  onChange={e => updateConstraint(index, 'severity', e.target.value)}
                  style={styles['selectSmall']}
                >
                  <option value="error">Error</option>
                  <option value="warning">Warning</option>
                </select>
                <button type="button" onClick={() => removeConstraint(index)} style={styles['buttonDangerSmall']}>×</button>
              </div>
            ))}

            <div style={styles['sectionHeader']}>
              <h4 style={styles['subsectionTitle']}>Affected Services / Paths</h4>
              <button type="button" onClick={addAffect} style={styles['buttonSmall']}>Add Affected Target</button>
            </div>
            {formData.affects.map((affect, index) => (
              <div key={index} style={styles['constraintRow']}>
                <select
                  value={affect.type}
                  onChange={e => updateAffect(index, 'type', e.target.value)}
                  style={styles['selectSmall']}
                >
                  <option value="path">Path</option>
                  <option value="entity">Service/Component</option>
                  <option value="package">Package</option>
                </select>
                <input
                  type="text"
                  value={affect.pattern}
                  onChange={e => updateAffect(index, 'pattern', e.target.value)}
                  placeholder="Pattern (e.g., services/payment/** or payment-service)"
                  style={styles['inputSmall']}
                />
                <label style={styles['checkboxLabel']}>
                  <input
                    type="checkbox"
                    checked={affect.negate || false}
                    onChange={e => updateAffect(index, 'negate', e.target.checked)}
                  />
                  Negate (exclude)
                </label>
                <button type="button" onClick={() => removeAffect(index)} style={styles['buttonDangerSmall']}>×</button>
              </div>
            ))}

            <div style={styles['modalActions']}>
              <button type="button" onClick={() => setShowNewDecision(false)} style={styles['buttonSecondary']} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" style={styles['buttonPrimary']} disabled={submitting}>
                {submitting ? 'Creating...' : 'Create Decision'}
              </button>
            </div>
          </form>
        </Modal>
      )}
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
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6', flexWrap: 'wrap', gap: '12px' },
  toolbarActions: { display: 'flex', gap: '8px' },
  sectionTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  button: { padding: '8px 16px', background: '#ffffff', color: '#0052cc', border: '1px solid #0052cc', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonPrimary: { padding: '8px 16px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonSecondary: { padding: '8px 16px', background: '#ffffff', color: '#42526e', border: '1px solid #dfe1e6', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  buttonSmall: { padding: '4px 12px', fontSize: '12px', borderRadius: '3px', cursor: 'pointer', background: '#deebff', color: '#0052cc', border: '1px solid #0052cc' },
  buttonDangerSmall: { padding: '4px 10px', fontSize: '12px', borderRadius: '3px', cursor: 'pointer', background: '#ffebe6', color: '#de350b', border: '1px solid #ff8f73' },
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
  form: { display: 'flex', flexDirection: 'column', gap: '16px', padding: '0 24px 24px' },
  formRow: { display: 'flex', gap: '16px', flexWrap: 'wrap' },
  formField: { display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minWidth: '200px' },
  formLabel: { fontSize: '13px', fontWeight: 500, color: '#172b4d' },
  required: { color: '#de350b' },
  input: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%' },
  textarea: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%', fontFamily: 'inherit', resize: 'vertical' },
  select: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%' },
  selectSmall: { padding: '6px 8px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '13px', minWidth: '120px' },
  inputSmall: { padding: '6px 8px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '13px', flex: 1, minWidth: '120px' },
  checkboxLabel: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#42526e' },
  constraintRow: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', padding: '8px', background: '#fafafa', borderRadius: '4px', border: '1px solid #dfe1e6' },
  sectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' },
  subsectionTitle: { margin: 0, fontSize: '14px', fontWeight: 600, color: '#172b4d' },
  helpText: { fontSize: '11px', color: '#6b778c', marginTop: '4px' },
  formError: { color: '#de350b', fontSize: '12px', background: '#ffebe6', padding: '8px', borderRadius: '4px' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(9,30,66,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modalContent: { background: '#ffffff', borderRadius: '8px', padding: '24px', width: '100%', maxWidth: '800px', maxHeight: '90vh', overflow: 'auto', boxShadow: '0 8px 30px rgba(9,30,66,0.3)' },
  modalHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' },
  modalTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  modalClose: { background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#6b778c', lineHeight: 1 },
  modalActions: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #dfe1e6' },
};

function FormField({ label, required, children, error }: { label: string; required?: boolean; children: React.ReactNode; error?: string }) {
  return (
    <div style={styles['formField']}>
      <label style={styles['formLabel']}>{label} {required && <span style={styles['required']}>*</span>}</label>
      {children}
      {error && <span style={{ fontSize: '11px', color: '#de350b' }}>{error}</span>}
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