import type React from 'react';

export const THEME = {
  bgCanvas: '#090B10',
  bgRail: '#0D1017',
  bgSurface: '#131822',
  bgSurfaceElevated: '#181F2C',
  bgHover: '#1D2536',
  bgInput: '#0B0E14',
  border: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.16)',
  borderAccent: 'rgba(99, 102, 241, 0.45)',
  textPrimary: '#F3F4F6',
  textSecondary: '#9CA3AF',
  textMuted: '#6B7280',
  accent: '#6366F1',
  accentBright: '#818CF8',
  accentSoft: 'rgba(99, 102, 241, 0.15)',
  violet: '#8B5CF6',
  cyan: '#06B6D4',
  cyanSoft: 'rgba(6, 182, 212, 0.14)',
  emerald: '#10B981',
  emeraldSoft: 'rgba(16, 185, 129, 0.14)',
  amber: '#F59E0B',
  amberSoft: 'rgba(245, 158, 11, 0.14)',
  red: '#EF4444',
  redSoft: 'rgba(239, 68, 68, 0.14)',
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
    color: '#FCA5A5',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  btnSuccess: {
    padding: '7px 12px',
    borderRadius: '7px',
    border: '1px solid rgba(16, 185, 129, 0.4)',
    background: THEME.emeraldSoft,
    color: '#6EE7B7',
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
    background: 'rgba(255, 255, 255, 0.06)',
    border: `1px solid ${THEME.border}`,
    padding: '2px 6px',
    borderRadius: '5px',
    color: '#C7D2FE',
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
    color: '#FCA5A5',
    fontSize: '13px',
  },
  successBanner: {
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(16, 185, 129, 0.35)',
    background: THEME.emeraldSoft,
    color: '#6EE7B7',
    fontSize: '13px',
  },
};

export function statusBadgeStyle(status: string): React.CSSProperties {
  switch (status) {
    case 'Approved':
    case 'active':
    case 'ALIGNED':
      return { background: THEME.emeraldSoft, color: '#6EE7B7', border: '1px solid rgba(16, 185, 129, 0.35)' };
    case 'In Review':
    case 'Proposed':
    case 'pending':
      return { background: THEME.accentSoft, color: '#A5B4FC', border: '1px solid rgba(99, 102, 241, 0.4)' };
    case 'POTENTIAL_CONFLICT':
    case 'expired':
    case 'Superseded':
      return { background: THEME.amberSoft, color: '#FCD34D', border: '1px solid rgba(245, 158, 11, 0.35)' };
    case 'CONFIRMED_VIOLATION':
    case 'Reversed':
    case 'revoked':
    case 'rejected':
      return { background: THEME.redSoft, color: '#FCA5A5', border: '1px solid rgba(239, 68, 68, 0.4)' };
    default:
      return { background: 'rgba(255, 255, 255, 0.06)', color: THEME.textSecondary, border: `1px solid ${THEME.border}` };
  }
}

export function formatShortDate(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toISOString().slice(0, 10);
}
