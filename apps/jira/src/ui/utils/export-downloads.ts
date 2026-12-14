import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { formatShortDate, type UiConstraint, type UiDecision } from '../theme/styles';
import {
  presentDecisionStatus,
  presentImpactScope,
  presentReversibility,
} from './plain-language';

export interface ExportPrincipalLike {
  readonly id?: string | undefined;
  readonly accountId?: string | undefined;
  readonly displayName?: string | undefined;
}

export interface GovernanceExportInput {
  readonly rawJson: string;
  readonly decisions: readonly UiDecision[];
  readonly principals?: readonly ExportPrincipalLike[] | undefined;
  readonly exportedAt?: string | undefined;
  readonly isSample: boolean;
  readonly title?: string | undefined;
}

const JIRA_ACCOUNT_ID_REGEX = /\b(?:557058|6[0-9]{2,}|7[0-9]{4,}|[0-9a-f]{6,}):[0-9a-f-]{6,}\b/gi;
const TEST_ACCOUNT_ID_REGEX = /\bacc-[a-z0-9_-]+\b/gi;

export function scrubAccountIds(raw: string): string {
  return raw
    .replace(JIRA_ACCOUNT_ID_REGEX, 'Jira user')
    .replace(TEST_ACCOUNT_ID_REGEX, 'Jira user')
    .trim();
}

function buildNameDirectory(
  decisions: readonly UiDecision[],
  principals: readonly ExportPrincipalLike[] = [],
): Map<string, string> {
  const dir = new Map<string, string>();
  for (const p of principals) {
    const key = p.id ?? p.accountId;
    if (key && p.displayName && p.displayName !== key) {
      dir.set(key, scrubAccountIds(p.displayName));
    }
  }
  for (const d of decisions) {
    if (d.owner && d.ownerDisplayName && d.ownerDisplayName !== d.owner) {
      dir.set(d.owner, scrubAccountIds(d.ownerDisplayName));
    }
    for (const prof of d.approverProfiles ?? []) {
      if (prof.accountId && prof.displayName && prof.displayName !== prof.accountId) {
        dir.set(prof.accountId, scrubAccountIds(prof.displayName));
      }
    }
    for (const prof of d.review?.approvalProfiles ?? []) {
      if (prof.accountId && prof.displayName && prof.displayName !== prof.accountId) {
        dir.set(prof.accountId, scrubAccountIds(prof.displayName));
      }
    }
  }
  return dir;
}

function resolveHumanName(
  rawIdOrName: string | undefined,
  dir: Map<string, string>,
  fallback = 'Jira user',
): string {
  if (!rawIdOrName || !rawIdOrName.trim()) return fallback;
  const direct = dir.get(rawIdOrName);
  if (direct && direct.trim()) return direct;
  const cleaned = scrubAccountIds(rawIdOrName);
  return cleaned || fallback;
}

function formatConstraintsSummary(constraints: readonly UiConstraint[] | undefined): string {
  if (!constraints || constraints.length === 0) return 'None recorded';
  return constraints
    .map((c) => {
      const verb = c.polarity === 'forbid' ? 'Must not use' : 'Must use';
      const terms = c.terms.length > 0 ? c.terms.join(', ') : c.pattern;
      const alt = c.recommendation ? ` (Guidance: ${scrubAccountIds(c.recommendation)})` : '';
      return `${verb} ${terms}${alt}`;
    })
    .join('; ');
}

function formatDecisionAppliesTo(d: UiDecision): string {
  const parts = [...(d.affectedServices ?? []), ...(d.affectedPaths ?? [])];
  return parts.length > 0 ? parts.join(', ') : 'No services or paths specified';
}

function formatApproversNames(d: UiDecision, dir: Map<string, string>): string {
  const ids =
    (d.approvers && d.approvers.length > 0
      ? d.approvers
      : d.approverProfiles?.map((p) => p.accountId)) ?? [];
  if (ids.length === 0) return 'None listed';
  const names = ids.map((id) => resolveHumanName(id, dir, 'Listed approver'));
  return [...new Set(names)].join(', ');
}

/**
 * Generates exact byte-for-byte JSON blob so Bitbucket's SHA-256 checksum
 * (`checksumSha256`) remains completely unchanged and verifiable.
 */
export function buildJsonBlob(rawJson: string): Blob {
  return new Blob([rawJson], { type: 'application/json' });
}

/**
 * Generates a plain-English `.txt` summary from visible decisions.
 * Never includes Jira account IDs, labels `[SAMPLE]` data when sample mode is active,
 * and states that only `.json` works with the Bitbucket pull request check.
 */
export function buildTxtExport(input: GovernanceExportInput): string {
  const dir = buildNameDirectory(input.decisions, input.principals);
  const dateLabel = formatShortDate(input.exportedAt ?? new Date().toISOString());
  const headerTitle = input.title ?? 'Archon-Deciso Architectural Decisions Summary';

  const lines: string[] = [
    input.isSample ? `[SAMPLE DATA] ${headerTitle}` : headerTitle,
    `Export date: ${dateLabel}`,
    `Total decisions: ${input.decisions.length}`,
    '',
    'IMPORTANT: Only the JSON (.json) file works with the Bitbucket pull request check (.archon-deciso/governance.json).',
    'This .txt summary leaves out Jira account IDs for human sharing.',
  ];

  if (input.isSample) {
    lines.push(
      'NOTE: This export contains isolated [SAMPLE] decisions and does not represent live Jira records.',
    );
  }

  lines.push('', '========================================================================');

  if (input.decisions.length === 0) {
    lines.push('', 'No architectural decisions were included in this view.');
    return lines.join('\n');
  }

  for (const d of input.decisions) {
    const samplePrefix = d.isSample || input.isSample ? '[SAMPLE] ' : '';
    const statusLabel = presentDecisionStatus(d.status).label;
    const ownerName = resolveHumanName(d.ownerDisplayName ?? d.owner, dir, 'Decision owner');
    const approverNames = formatApproversNames(d, dir);
    const statement = scrubAccountIds(d.statement ?? d.summary ?? '—');

    lines.push(
      '',
      `${samplePrefix}${d.id}: ${d.title}`,
      `Status: ${statusLabel}`,
      `Domain: ${d.domain}`,
      `Owner: ${ownerName}`,
      `How easy to undo: ${presentReversibility(d.reversibility)}`,
      `Impact scope: ${presentImpactScope(d.blastRadius)}`,
      `Applies to: ${formatDecisionAppliesTo(d)}`,
      `Rule: ${statement}`,
      `Checks: ${formatConstraintsSummary(d.constraints)}`,
      `Required approvers: ${approverNames}`,
      `Updated: ${formatShortDate(d.updatedAt ?? d.date)}`,
      '------------------------------------------------------------------------',
    );
  }

  return lines.join('\n');
}

function makeDocxRow(label: string, value: string): TableRow {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' } as const;
  return new TableRow({
    children: [
      new TableCell({
        width: { size: 28, type: WidthType.PERCENTAGE },
        borders: { top: border, bottom: border, left: border, right: border },
        children: [
          new Paragraph({
            children: [new TextRun({ text: label, bold: true, size: 20 })],
          }),
        ],
      }),
      new TableCell({
        width: { size: 72, type: WidthType.PERCENTAGE },
        borders: { top: border, bottom: border, left: border, right: border },
        children: [
          new Paragraph({
            children: [new TextRun({ text: value, size: 20 })],
          }),
        ],
      }),
    ],
  });
}

/**
 * Generates a real Word `.docx` document using the `docx` npm package with title,
 * export date, bitbucket/sample notice, and one formatted table per decision.
 * Jira account IDs are stripped/omitted from the document.
 */
export async function buildDocxExport(input: GovernanceExportInput): Promise<Blob> {
  const dir = buildNameDirectory(input.decisions, input.principals);
  const dateLabel = formatShortDate(input.exportedAt ?? new Date().toISOString());
  const baseTitle = input.title ?? 'Archon-Deciso Architectural Decisions';
  const docTitle = input.isSample ? `[SAMPLE DATA] ${baseTitle}` : baseTitle;

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: docTitle,
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Export date: ${dateLabel}   |   Decisions: ${input.decisions.length}`, italics: true, size: 20 }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: 'Note: Only the JSON (.json) file works with the Bitbucket pull request check (.archon-deciso/governance.json). This Word document omits Jira account IDs.',
          size: 20,
        }),
      ],
    }),
  ];

  if (input.isSample) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: '[SAMPLE] This document was generated from isolated sample data, not live Jira records.',
            bold: true,
            size: 20,
          }),
        ],
      }),
    );
  }

  if (input.decisions.length === 0) {
    children.push(
      new Paragraph({
        text: 'No architectural decisions were included in this view.',
      }),
    );
  } else {
    for (const d of input.decisions) {
      const sampleTag = d.isSample || input.isSample ? '[SAMPLE] ' : '';
      const statusLabel = presentDecisionStatus(d.status).label;
      const ownerName = resolveHumanName(d.ownerDisplayName ?? d.owner, dir, 'Decision owner');
      const approverNames = formatApproversNames(d, dir);
      const statement = scrubAccountIds(d.statement ?? d.summary ?? '—');

      children.push(
        new Paragraph({
          text: `${sampleTag}${d.id} — ${d.title}`,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 120 },
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            makeDocxRow('Decision ID', `${sampleTag}${d.id}`),
            makeDocxRow('Status', statusLabel),
            makeDocxRow('Domain', d.domain),
            makeDocxRow('Owner', ownerName),
            makeDocxRow('How easy to undo', presentReversibility(d.reversibility)),
            makeDocxRow('Impact scope', presentImpactScope(d.blastRadius)),
            makeDocxRow('Applies to', formatDecisionAppliesTo(d)),
            makeDocxRow('Rule statement', statement),
            makeDocxRow('Checks', formatConstraintsSummary(d.constraints)),
            makeDocxRow('Required approvers', approverNames),
            makeDocxRow('Updated', formatShortDate(d.updatedAt ?? d.date)),
          ],
        }),
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBlob(doc);
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
