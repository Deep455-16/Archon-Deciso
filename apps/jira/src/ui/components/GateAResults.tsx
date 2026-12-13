import React from 'react';

interface ClassificationResult {
  verdict: 'CONFIRMED_VIOLATION' | 'POTENTIAL_CONFLICT' | 'ALIGNED' | 'NOT_GOVERNED';
  decisionId: string;
  decisionTitle: string;
  constraintIds: string[];
  explanation: string;
  evidence: Array<{ type: string; path: string; snippet: string }>;
}

interface GateAEvaluation {
  subjectId: string;
  subjectType: 'issue' | 'pr' | 'commit';
  classifications: ClassificationResult[];
  deterministicChecks: Array<{ ruleId: string; passed: boolean; message: string }>;
  retrievalResults: Array<{ decisionId: string; score: number; matchedTerms: string[] }>;
  overallVerdict: 'VIOLATION' | 'CONFLICT' | 'CLEAN';
}

interface GateAResultsProps {
  evaluation: unknown;
  loading: boolean;
  error: string | null;
  onReEvaluate: () => void;
}

export function GateAResults({ evaluation, loading, error, onReEvaluate }: GateAResultsProps) {
  if (loading) {
    return <div style={styles['loading']}>Evaluating Gate A...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error evaluating Gate A: {error}</p>
        <button onClick={onReEvaluate} style={styles['button']}>Retry</button>
      </div>
    );
  }

  if (!evaluation) {
    return <div style={styles['emptyState']}>No evaluation available. Click Re-evaluate to run Gate A.</div>;
  }

  const evalResult = evaluation as GateAEvaluation;

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <div>
          <h2 style={styles['sectionTitle']}>Gate A: Change Gate Results</h2>
          <div style={styles['overallVerdict']}>
            Overall: <span style={{ ...styles['verdictBadge'], ...getVerdictStyle(evalResult.overallVerdict) }}>{evalResult.overallVerdict}</span>
          </div>
        </div>
        <button onClick={onReEvaluate} style={styles['button']} disabled={loading}>
          {loading ? 'Re-evaluating...' : 'Re-evaluate'}
        </button>
      </div>

      <div style={styles['summaryGrid']}>
        <SummaryCard title="Total Classifications" value={(evalResult.classifications ?? []).length} color="#172b4d" />
        <SummaryCard title="Violations" value={(evalResult.classifications ?? []).filter(c => c.verdict === 'CONFIRMED_VIOLATION').length} color="#de350b" />
        <SummaryCard title="Conflicts" value={(evalResult.classifications ?? []).filter(c => c.verdict === 'POTENTIAL_CONFLICT').length} color="#ff8b00" />
        <SummaryCard title="Aligned" value={(evalResult.classifications ?? []).filter(c => c.verdict === 'ALIGNED').length} color="#00875a" />
        <SummaryCard title="Not Governed" value={(evalResult.classifications ?? []).filter(c => c.verdict === 'NOT_GOVERNED').length} color="#6b778c" />
        <SummaryCard title="Deterministic Checks" value={`${(evalResult.deterministicChecks ?? []).filter(c => c.passed).length} / ${(evalResult.deterministicChecks ?? []).length}`} color="#0052cc" />
      </div>

      {(evalResult.classifications ?? []).length > 0 && (
        <div style={styles['section']}>
          <h3 style={styles['sectionTitle']}>Classifications</h3>
          <div style={styles['list']}>
            {(evalResult.classifications ?? []).map((c, i) => (
              <ClassificationCard key={i} classification={c} index={i} />
            ))}
          </div>
        </div>
      )}

      {(evalResult.deterministicChecks ?? []).length > 0 && (
        <div style={styles['section']}>
          <h3 style={styles['sectionTitle']}>Deterministic Checks</h3>
          <div style={styles['checkList']}>
            {(evalResult.deterministicChecks ?? []).map((check, i) => (
              <div key={i} style={styles['checkItem']}>
                <span style={{ ...styles['checkIcon'], ...(check.passed ? styles['checkPass'] : styles['checkFail']) }}>
                  {check.passed ? '✓' : '✗'}
                </span>
                <div style={styles['checkContent']}>
                  <code style={styles['checkRule']}>{check.ruleId}</code>
                  <span>{check.message}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(evalResult.retrievalResults ?? []).length > 0 && (
        <div style={styles['section']}>
          <h3 style={styles['sectionTitle']}>Retrieval Results (BM25)</h3>
          <div style={styles['retrievalList']}>
            {(evalResult.retrievalResults ?? []).map((r, i) => (
              <div key={i} style={styles['retrievalItem']}>
                <code style={styles['retrievalDecision']}>{r.decisionId}</code>
                <span style={styles['retrievalScore']}>Score: {r.score.toFixed(3)}</span>
                <span style={styles['retrievalTerms']}>Matched: {r.matchedTerms.join(', ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ClassificationCard({ classification, index }: { classification: ClassificationResult; index: number }) {
  const [expanded, setExpanded] = React.useState(false);

  return (
    <div style={{ ...styles['card'], ...getCardStyle(classification.verdict) }}>
      <div style={styles['cardHeader']} onClick={() => setExpanded(!expanded)}>
        <div style={styles['cardMain']}>
          <div style={styles['cardTitleRow']}>
            <span style={styles['index']}>#{index + 1}</span>
            <code style={styles['decisionId']}>{classification.decisionId}</code>
            <span style={styles['decisionTitle']}>{classification.decisionTitle}</span>
            <span style={{ ...styles['verdictBadge'], ...getVerdictStyle(classification.verdict) }}>
              {classification.verdict}
            </span>
          </div>
          <div style={styles['cardExplanation']}>{classification.explanation}</div>
        </div>
        <span style={styles['expandIcon']}>{expanded ? '▼' : '▶'}</span>
      </div>

      {expanded && (
        <div style={styles['cardDetails']}>
          {classification.constraintIds.length > 0 && (
            <div style={styles['detailSection']}>
              <div style={styles['detailLabel']}>Constraint IDs:</div>
              <div style={styles['constraintList']}>
                {classification.constraintIds.map((id, i) => (
                  <code key={i} style={styles['constraintTag']}>{id}</code>
                ))}
              </div>
            </div>
          )}
          {classification.evidence.length > 0 && (
            <div style={styles['detailSection']}>
              <div style={styles['detailLabel']}>Evidence:</div>
              <div style={styles['evidenceList']}>
                {classification.evidence.map((e, i) => (
                  <div key={i} style={styles['evidenceItem']}>
                    <span style={styles['evidenceType']}>{e.type}</span>
                    <code style={styles['evidencePath']}>{e.path}</code>
                    <div style={styles['evidenceSnippet']}>{e.snippet}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ title, value, color }: { title: string; value: number | string; color: string }) {
  return (
    <div style={styles['summaryCard']}>
      <div style={{ ...styles['summaryValue'], color }}>{value}</div>
      <div style={styles['summaryTitle']}>{title}</div>
    </div>
  );
}

function getVerdictStyle(verdict: string): React.CSSProperties {
  const styles: Record<string, React.CSSProperties> = {
    VIOLATION: { background: '#ffebe6', color: '#de350b' },
    CONFLICT: { background: '#fff4e6', color: '#b14c00' },
    CLEAN: { background: '#e3fcef', color: '#006644' },
    CONFIRMED_VIOLATION: { background: '#ffebe6', color: '#de350b' },
    POTENTIAL_CONFLICT: { background: '#fff4e6', color: '#b14c00' },
    ALIGNED: { background: '#e3fcef', color: '#006644' },
    NOT_GOVERNED: { background: '#f4f5f7', color: '#6b778c' },
  };
  return styles[verdict] || { background: '#f4f5f7', color: '#42526e' };
}

function getCardStyle(verdict: string): React.CSSProperties {
  const styles: Record<string, React.CSSProperties> = {
    CONFIRMED_VIOLATION: { borderColor: '#ff8f73', background: '#fffafa' },
    POTENTIAL_CONFLICT: { borderColor: '#ffbd69', background: '#fffaf0' },
    ALIGNED: { borderColor: '#57d9a3', background: '#f0fff8' },
    NOT_GOVERNED: { borderColor: '#dfe1e6', background: '#fafafa' },
  };
  return styles[verdict] || { borderColor: '#dfe1e6', background: '#fafafa' };
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6', flexWrap: 'wrap', gap: '12px' },
  sectionTitle: { margin: '0 0 4px 0', fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  overallVerdict: { fontSize: '13px', color: '#42526e' },
  verdictBadge: { padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 500 },
  button: { padding: '8px 16px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  summaryGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  summaryCard: { background: '#f4f5f7', borderRadius: '8px', padding: '16px', textAlign: 'center' },
  summaryValue: { fontSize: '28px', fontWeight: 700, lineHeight: 1 },
  summaryTitle: { fontSize: '11px', color: '#6b778c', marginTop: '4px' },
  section: { padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  list: { display: 'flex', flexDirection: 'column', gap: '12px' },
  card: { border: '1px solid', borderRadius: '8px', overflow: 'hidden', background: '#fafafa' },
  cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '16px', cursor: 'pointer' },
  cardMain: { flex: 1 },
  cardTitleRow: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '8px' },
  index: { fontSize: '12px', color: '#6b778c', fontWeight: 500 },
  decisionId: { fontSize: '13px', fontWeight: 600, color: '#172b4d', background: '#f4f5f7', padding: '2px 8px', borderRadius: '4px' },
  decisionTitle: { fontSize: '13px', color: '#42526e', fontWeight: 500 },
  cardExplanation: { fontSize: '12px', color: '#42526e', lineHeight: 1.5 },
  expandIcon: { color: '#6b778c', fontSize: '12px' },
  cardDetails: { padding: '0 16px 16px', borderTop: '1px solid #dfe1e6' },
  detailSection: { marginBottom: '16px' },
  detailLabel: { fontSize: '11px', fontWeight: 600, color: '#6b778c', textTransform: 'uppercase', marginBottom: '8px' },
  constraintList: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  constraintTag: { background: '#deebff', color: '#0052cc', padding: '2px 8px', borderRadius: '12px', fontSize: '11px' },
  evidenceList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  evidenceItem: { background: '#ffffff', border: '1px solid #dfe1e6', borderRadius: '6px', padding: '8px' },
  evidenceType: { display: 'inline-block', background: '#f4f5f7', padding: '1px 6px', borderRadius: '3px', fontSize: '10px', color: '#6b778c', marginBottom: '4px' },
  evidencePath: { display: 'block', fontSize: '11px', color: '#172b4d', marginBottom: '4px' },
  evidenceSnippet: { fontSize: '11px', color: '#42526e', fontFamily: 'monospace', background: '#fafafa', padding: '4px 8px', borderRadius: '3px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  checkList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  checkItem: { display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px', background: '#fafafa', borderRadius: '6px', border: '1px solid #dfe1e6' },
  checkIcon: { width: '20px', height: '20px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 600, flexShrink: 0 },
  checkPass: { background: '#e3fcef', color: '#006644' },
  checkFail: { background: '#ffebe6', color: '#de350b' },
  checkContent: { display: 'flex', flexDirection: 'column', gap: '2px' },
  checkRule: { fontSize: '12px', color: '#0052cc', background: '#deebff', padding: '1px 6px', borderRadius: '3px', width: 'fit-content' },
  retrievalList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  retrievalItem: { display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', background: '#fafafa', borderRadius: '6px', border: '1px solid #dfe1e6' },
  retrievalDecision: { fontSize: '13px', fontWeight: 600, color: '#172b4d' },
  retrievalScore: { fontSize: '12px', color: '#0052cc', fontWeight: 500 },
  retrievalTerms: { fontSize: '12px', color: '#6b778c' },
  loading: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '24px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
  emptyState: { padding: '24px', textAlign: 'center', color: '#6b778c' },
};