import React from 'react';
import { SHARED_STYLES, statusBadgeStyle, THEME } from '../theme/styles';

interface IssueContextProps {
  readonly context: unknown;
  readonly loading: boolean;
  readonly error: string | null;
}

interface ParsedIssueContext {
  readonly issueKey: string;
  readonly summary: string;
  readonly description?: string;
  readonly issueType: string;
  readonly status: string;
  readonly assignee: string;
  readonly labels?: string[];
  readonly components?: string[];
  readonly changedFiles?: string[];
  readonly linkedPRs?: string[];
}

export function IssueContext({ context, loading, error }: IssueContextProps) {
  if (loading && !context) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary, fontSize: '13px' }}>
        Loading Jira issue context...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        Error loading issue context: {error}
      </div>
    );
  }

  if (!context) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textMuted, fontSize: '13px' }}>
        No issue context available.
      </div>
    );
  }

  const ctx = context as ParsedIssueContext;

  return (
    <div style={SHARED_STYLES['card']}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '12px',
          marginBottom: '12px',
        }}
      >
        <div>
          <div style={{ fontSize: '11px', fontWeight: 600, color: THEME.textMuted, textTransform: 'uppercase' }}>
            Operational Issue Context
          </div>
          <h3 style={{ margin: '4px 0 0', fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
            {ctx.summary}
          </h3>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
          <span
            style={{
              ...SHARED_STYLES['badge'],
              background: THEME.accentSoft,
              color: THEME.accentText,
              border: `1px solid ${THEME.borderAccent}`,
            }}
          >
            {ctx.issueType}
          </span>
          <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(ctx.status) }}>
            {ctx.status}
          </span>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '10px',
          paddingTop: '10px',
          borderTop: `1px solid ${THEME.border}`,
        }}
      >
        <div>
          <div style={labelStyle}>Assignee</div>
          <div style={{ fontSize: '12px', color: THEME.textPrimary, marginTop: '3px' }}>
            {ctx.assignee || 'Unassigned'}
          </div>
        </div>

        <div>
          <div style={labelStyle}>Components</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '3px' }}>
            {(ctx.components ?? []).length > 0 ? (
              (ctx.components ?? []).map((c) => (
                <span key={c} style={SHARED_STYLES['code']}>
                  {c}
                </span>
              ))
            ) : (
              <span style={{ fontSize: '12px', color: THEME.textMuted }}>—</span>
            )}
          </div>
        </div>

        <div>
          <div style={labelStyle}>Labels</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '3px' }}>
            {(ctx.labels ?? []).length > 0 ? (
              (ctx.labels ?? []).map((l) => (
                <span key={l} style={SHARED_STYLES['code']}>
                  {l}
                </span>
              ))
            ) : (
              <span style={{ fontSize: '12px', color: THEME.textMuted }}>—</span>
            )}
          </div>
        </div>

        <div>
          <div style={labelStyle}>Linked PRs</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '3px' }}>
            {(ctx.linkedPRs ?? []).length > 0 ? (
              (ctx.linkedPRs ?? []).map((p) => (
                <span key={p} style={SHARED_STYLES['code']}>
                  {p}
                </span>
              ))
            ) : (
              <span style={{ fontSize: '12px', color: THEME.textMuted }}>—</span>
            )}
          </div>
        </div>
      </div>

      {(ctx.changedFiles ?? []).length > 0 && (
        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: `1px solid ${THEME.border}` }}>
          <div style={labelStyle}>Changed Files</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
            {(ctx.changedFiles ?? []).map((f) => (
              <code key={f} style={SHARED_STYLES['code']}>
                {f}
              </code>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: '10px',
  fontWeight: 600,
  color: THEME.textMuted,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};
