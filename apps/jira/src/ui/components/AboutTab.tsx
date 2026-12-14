import React from 'react';
import Button from '@atlaskit/button/new';
import Lozenge, { type ThemeAppearance } from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import { token } from '@atlaskit/tokens';
import { ArchonLogo } from './ArchonLogo';

interface AboutTabProps {
  readonly onGoToDecisions: () => void;
}

const VERDICT_ROWS: ReadonlyArray<{
  readonly label: string;
  readonly appearance: ThemeAppearance;
  readonly meaning: string;
}> = [
  {
    label: 'Conflicts with decision',
    appearance: 'removed',
    meaning:
      'The change introduces a package, technology, or file change that an approved decision forbids, or leaves out something it requires.',
  },
  {
    label: 'Needs review',
    appearance: 'moved',
    meaning:
      'The change touches a service, connected dependency, or path covered by an approved decision and needs a human check to confirm alignment.',
  },
  {
    label: 'Follows decision',
    appearance: 'success',
    meaning: 'The change agrees with the rules in the cited approved decision.',
  },
  {
    label: 'Covered by temporary exception',
    appearance: 'inprogress',
    meaning:
      'A rule conflict applies here, but an approved time-boxed exception waives it until the expiry date.',
  },
  {
    label: 'No recorded decision applies',
    appearance: 'default',
    meaning: 'No approved architectural decision currently covers the service or file paths in this change.',
  },
];

export function AboutTab({ onGoToDecisions }: AboutTabProps) {
  const sectionCardStyle: React.CSSProperties = {
    border: `1px solid ${token('color.border')}`,
    borderRadius: token('radius.small', '4px'),
    background: token('elevation.surface.raised'),
    padding: token('space.200', '16px'),
    display: 'flex',
    flexDirection: 'column',
    gap: token('space.100', '8px'),
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
      {/* Screen purpose + emblem + one primary action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: token('space.150', '12px'),
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: token('space.150', '12px') }}>
          <ArchonLogo variant="symbol" size={32} />
          <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
            Understand what Archon-Deciso checks, how verdicts work, and what its current limits are.
          </p>
        </div>
        <Button appearance="primary" onClick={onGoToDecisions}>
          Go to Decisions
        </Button>
      </div>

      {/* 1. The problem */}
      <section style={sectionCardStyle}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: token('color.text') }}>
          The problem
        </h2>
        <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.55, color: token('color.text.subtle') }}>
          Architectural decisions often live in scattered docs while daily engineering changes happen in Jira issues and Bitbucket pull requests. Teams can unintentionally add dependencies or change connected services in ways that break agreed rules.
        </p>
      </section>

      {/* 2. How it works in 3 steps */}
      <section style={sectionCardStyle}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: token('color.text') }}>
          How it works in 3 steps
        </h2>
        <ol
          style={{
            margin: 0,
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: token('space.100', '8px'),
            fontSize: '14px',
            lineHeight: 1.5,
            color: token('color.text.subtle'),
          }}
        >
          <li>
            <strong style={{ color: token('color.text') }}>Record a decision</strong> — Write the rule, pick which services or file paths it covers, and get required approvers to sign off.
          </li>
          <li>
            <strong style={{ color: token('color.text') }}>Check changes automatically</strong> — When a Jira issue or pull request touches those services (directly or through a dependency), Archon-Deciso checks it against approved decisions.
          </li>
          <li>
            <strong style={{ color: token('color.text') }}>Resolve conflicts with an audit trail</strong> — Update the change to follow the rule, or request a time-boxed temporary exception approved by a listed reviewer.
          </li>
        </ol>
      </section>

      {/* 3. Verdict meanings */}
      <section style={sectionCardStyle}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: token('color.text') }}>
          Verdict meanings
        </h2>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr
                style={{
                  borderBottom: `1px solid ${token('color.border')}`,
                  textAlign: 'left',
                  color: token('color.text.subtle'),
                }}
              >
                <th style={{ padding: '8px 12px 8px 0', whiteSpace: 'nowrap' }}>Verdict</th>
                <th style={{ padding: '8px 0' }}>What it means</th>
              </tr>
            </thead>
            <tbody>
              {VERDICT_ROWS.map((row) => (
                <tr key={row.label} style={{ borderBottom: `1px solid ${token('color.border')}` }}>
                  <td style={{ padding: '10px 12px 10px 0', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    <Lozenge appearance={row.appearance} isBold>
                      {row.label}
                    </Lozenge>
                  </td>
                  <td style={{ padding: '10px 0', color: token('color.text.subtle'), lineHeight: 1.45 }}>
                    {row.meaning}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Limitations */}
      <section style={sectionCardStyle}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: token('color.text') }}>
          Limitations
        </h2>
        <ul
          style={{
            margin: 0,
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: token('space.100', '8px'),
            fontSize: '14px',
            lineHeight: 1.5,
            color: token('color.text.subtle'),
          }}
        >
          <li>
            Bitbucket Cloud pull request checks read the repository&apos;s committed{' '}
            <code>.archon-deciso/governance.json</code> file (exported from{' '}
            <strong>More → Export for Bitbucket</strong>) because Atlassian Forge storage is isolated per app installation.
          </li>
          <li>
            Bitbucket merge checks run in advisory mode (they post or update a review comment with cited decisions and do not block merges).
          </li>
          <li>
            Built-in quick answers in the <strong>Ask</strong> tab are rule-based lookups from your stored decisions and graph; open-ended AI conversation runs through <strong>Open in Rovo</strong> when Rovo is enabled on your site.
          </li>
          <li>
            Sample records labelled <strong>[SAMPLE]</strong> stay strictly isolated from your live Jira decisions and projects.
          </li>
        </ul>
      </section>

      <SectionMessage appearance="information">
        <p>
          Checks run deterministically from recorded rules and service relationships first. When evidence is missing, Archon-Deciso says no recorded decision applies rather than guessing.
        </p>
      </SectionMessage>

      {/* Collapsed technical details */}
      <details
        style={{
          border: `1px solid ${token('color.border')}`,
          borderRadius: token('radius.small', '4px'),
          padding: token('space.150', '12px'),
          background: token('elevation.surface.sunken'),
          fontSize: '12px',
          color: token('color.text.subtle'),
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, color: token('color.text') }}>
          Details
        </summary>
        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div>
            <strong>Change evaluation engine:</strong> Pure TypeScript deterministic matching (Gate A) combining service graph traversal, path glob matching, package/term matching, and BM25 lexical retrieval.
          </div>
          <div>
            <strong>Proposal conflict check:</strong> Powered by <code>@adrkit/evaluator</code> Pass-0 checks before new proposals enter review (Gate B).
          </div>
          <div>
            <strong>Storage and audit log:</strong> Persisted in Atlassian Forge KVS with SHA-256 hash-chained audit entries and separate keys for live vs. [SAMPLE] data.
          </div>
        </div>
      </details>
    </div>
  );
}
