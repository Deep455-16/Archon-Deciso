import type React from 'react';

export type WorkspaceDataMode = 'connected' | 'demo';

export type AppTab =
  | 'home'
  | 'rovo'
  | 'graph'
  | 'whatif'
  | 'registry'
  | 'history'
  | 'approvals'
  | 'governance'
  | 'gate-a'
  | 'jira'
  | 'pr';

export const THEME = {
  bgCanvas: 'var(--ad-bg-canvas, #090B10)',
  bgRail: 'var(--ad-bg-rail, #0D1017)',
  bgSurface: 'var(--ad-bg-surface, #131822)',
  bgSurfaceElevated: 'var(--ad-bg-surface-elevated, #181F2C)',
  bgHover: 'var(--ad-bg-hover, #1D2536)',
  bgInput: 'var(--ad-bg-input, #0B0E14)',
  border: 'var(--ad-border, rgba(255, 255, 255, 0.08))',
  borderStrong: 'var(--ad-border-strong, rgba(255, 255, 255, 0.16))',
  borderAccent: 'var(--ad-border-accent, rgba(99, 102, 241, 0.45))',
  textPrimary: 'var(--ad-text-primary, #F3F4F6)',
  textSecondary: 'var(--ad-text-secondary, #9CA3AF)',
  textMuted: 'var(--ad-text-muted, #6B7280)',
  accent: 'var(--ad-accent, #6366F1)',
  accentBright: 'var(--ad-accent-bright, #818CF8)',
  accentSoft: 'var(--ad-accent-soft, rgba(99, 102, 241, 0.15))',
  accentText: 'var(--ad-accent-text, #C7D2FE)',
  violet: 'var(--ad-violet, #8B5CF6)',
  cyan: 'var(--ad-cyan, #06B6D4)',
  cyanSoft: 'var(--ad-cyan-soft, rgba(6, 182, 212, 0.14))',
  cyanText: 'var(--ad-cyan-text, #67E8F9)',
  emerald: 'var(--ad-emerald, #10B981)',
  emeraldSoft: 'var(--ad-emerald-soft, rgba(16, 185, 129, 0.14))',
  emeraldText: 'var(--ad-emerald-text, #6EE7B7)',
  amber: 'var(--ad-amber, #F59E0B)',
  amberSoft: 'var(--ad-amber-soft, rgba(245, 158, 11, 0.14))',
  amberText: 'var(--ad-amber-text, #FCD34D)',
  red: 'var(--ad-red, #EF4444)',
  redSoft: 'var(--ad-red-soft, rgba(239, 68, 68, 0.14))',
  redText: 'var(--ad-red-text, #FCA5A5)',
  codeBg: 'var(--ad-code-bg, rgba(255, 255, 255, 0.06))',
} as const;

export interface UiActor {
  readonly authenticated: boolean;
  readonly accountId: string | null;
  readonly displayName: string;
  readonly avatarUrl?: string | undefined;
}

export interface UiApproverProfile {
  readonly accountId: string;
  readonly displayName: string;
}

export interface UiObjection {
  readonly id: string;
  readonly by: string;
  readonly summary: string;
  readonly createdAt: string;
  readonly resolved: boolean;
  readonly resolvedBy?: string;
  readonly resolvedAt?: string;
  readonly resolutionNote?: string;
}

export interface UiConstraint {
  readonly id: string;
  readonly polarity: 'forbid' | 'require';
  readonly targetKind: 'package' | 'technology' | 'path' | 'practice';
  readonly pattern: string;
  readonly terms: string[];
  readonly quote: string;
  readonly recommendation: string;
}

export interface UiDecision {
  readonly id: string;
  readonly adrId?: string;
  readonly version?: number;
  readonly title: string;
  readonly status: string;
  readonly domain: string;
  readonly reversibility: 'two-way-door' | 'one-way-door' | 'unknown';
  readonly blastRadius: 'component' | 'team' | 'cross-team' | 'org';
  readonly owner: string;
  readonly ownerDisplayName?: string;
  readonly proposedBy?: string;
  readonly proposedByDisplayName?: string;
  readonly approvers?: string[];
  /** Audience restriction (accountIds). Empty/absent = visible to the whole Jira site. */
  readonly visibleTo?: string[];
  readonly isRestricted?: boolean;
  readonly approverProfiles?: UiApproverProfile[];
  readonly review?: {
    readonly tier: string;
    readonly quorum: number;
    readonly approvals: string[];
    readonly approvalProfiles?: UiApproverProfile[];
    readonly objections: UiObjection[];
    readonly slaDays?: number;
    readonly queuedAt?: string;
    readonly decidedAt?: string;
    readonly routedHuman?: string;
  };
  readonly affectedServices?: string[];
  readonly affectedPaths?: string[];
  readonly date: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly statement?: string;
  readonly summary?: string;
  readonly rationale?: string;
  readonly constraints?: UiConstraint[];
  readonly isSample?: boolean;
}

export interface UiException {
  readonly id: string;
  readonly decisionId: string;
  readonly subjectId: string;
  readonly reason: string;
  readonly requestedBy: string;
  readonly approvedBy?: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly requestedDays?: number;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly decisionNote?: string;
  readonly status: 'pending' | 'active' | 'expired' | 'revoked' | 'rejected';
  readonly expiredAt?: string;
  readonly revokedAt?: string;
  readonly revokedBy?: string;
  readonly revocationReason?: string;
}

export interface UiDriftRecord {
  readonly subjectId: string;
  readonly subjectTitle: string;
  readonly completedAt: string;
  readonly touchedTargets: string[];
  readonly governingDecisionIds: string[];
  readonly reason: 'no_recorded_check' | 'expired_exception_unremediated' | 'unresolved_violation_merged';
}

export interface UiAuditEntry {
  readonly id: string;
  readonly seq: number;
  readonly timestamp: string;
  readonly actor: string;
  readonly action: string;
  readonly subjectId?: string;
  readonly decisionId?: string;
  readonly summary: string;
  readonly prevHash: string;
  readonly hash: string;
}

export interface UiGraphData {
  readonly nodes: Array<{
    readonly id: string;
    readonly type: string;
    readonly name: string;
    readonly aliases?: string[];
    readonly dependentCount?: number;
    readonly data?: {
      readonly pathPrefixes?: string[];
      readonly projectKeys?: string[];
      readonly owners?: string[];
      readonly securitySurface?: boolean;
      readonly production?: boolean;
      readonly regulated?: boolean;
    };
  }>;
  readonly edges: Array<{
    readonly id: string;
    readonly source: string;
    readonly target: string;
    readonly type: string;
    readonly label?: string;
    readonly propagation?: string;
  }>;
}

export const SHARED_STYLES: Record<string, React.CSSProperties> = {
  card: {
    background: THEME.bgSurface,
    border: `1px solid ${THEME.border}`,
    borderRadius: '10px',
    padding: '16px',
  },
  cardElevated: {
    background: THEME.bgSurfaceElevated,
    border: `1px solid ${THEME.borderStrong}`,
    borderRadius: '10px',
    padding: '16px',
  },
  btnPrimary: {
    padding: '8px 14px',
    borderRadius: '7px',
    border: '1px solid rgba(129, 140, 248, 0.45)',
    background: 'linear-gradient(180deg, #6366F1 0%, #4F46E5 100%)',
    color: '#FFFFFF',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
  btnSecondary: {
    padding: '8px 14px',
    borderRadius: '7px',
    border: `1px solid ${THEME.borderStrong}`,
    background: THEME.bgSurfaceElevated,
    color: THEME.textPrimary,
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
  btnDanger: {
    padding: '7px 12px',
    borderRadius: '7px',
    border: '1px solid rgba(239, 68, 68, 0.4)',
    background: THEME.redSoft,
    color: THEME.redText,
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  btnSuccess: {
    padding: '7px 12px',
    borderRadius: '7px',
    border: '1px solid rgba(16, 185, 129, 0.4)',
    background: THEME.emeraldSoft,
    color: THEME.emeraldText,
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  input: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: '7px',
    border: `1px solid ${THEME.borderStrong}`,
    background: THEME.bgInput,
    color: THEME.textPrimary,
    fontSize: '13px',
    outline: 'none',
  },
  select: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: '7px',
    border: `1px solid ${THEME.borderStrong}`,
    background: THEME.bgInput,
    color: THEME.textPrimary,
    fontSize: '13px',
    outline: 'none',
  },
  label: {
    fontSize: '12px',
    fontWeight: 600,
    color: THEME.textSecondary,
    letterSpacing: '0.02em',
  },
  code: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: '12px',
    background: THEME.codeBg,
    border: `1px solid ${THEME.border}`,
    padding: '2px 6px',
    borderRadius: '5px',
    color: THEME.accentText,
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '2px 8px',
    borderRadius: '999px',
    fontSize: '11px',
    fontWeight: 600,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
  },
  errorBanner: {
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(239, 68, 68, 0.35)',
    background: THEME.redSoft,
    color: THEME.redText,
    fontSize: '13px',
  },
  successBanner: {
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(16, 185, 129, 0.35)',
    background: THEME.emeraldSoft,
    color: THEME.emeraldText,
    fontSize: '13px',
  },
};

export function statusBadgeStyle(status: string): React.CSSProperties {
  switch (status) {
    case 'Approved':
    case 'active':
    case 'ALIGNED':
      return { background: THEME.emeraldSoft, color: THEME.emeraldText, border: '1px solid rgba(16, 185, 129, 0.35)' };
    case 'In Review':
    case 'Proposed':
    case 'pending':
      return { background: THEME.accentSoft, color: THEME.accentText, border: '1px solid rgba(99, 102, 241, 0.4)' };
    case 'POTENTIAL_CONFLICT':
    case 'expired':
    case 'Superseded':
      return { background: THEME.amberSoft, color: THEME.amberText, border: '1px solid rgba(245, 158, 11, 0.35)' };
    case 'CONFIRMED_VIOLATION':
    case 'Reversed':
    case 'revoked':
    case 'rejected':
      return { background: THEME.redSoft, color: THEME.redText, border: '1px solid rgba(239, 68, 68, 0.4)' };
    default:
      return { background: THEME.codeBg, color: THEME.textSecondary, border: `1px solid ${THEME.border}` };
  }
}

export function formatShortDate(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toISOString().slice(0, 10);
}

export function toSafeText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj['summary'] === 'string') return obj['summary'];
    if (typeof obj['message'] === 'string') return obj['message'];
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return String(value);
}
