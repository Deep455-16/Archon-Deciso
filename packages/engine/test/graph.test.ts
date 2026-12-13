import { describe, it, expect } from 'vitest';
import { RelationshipGraph } from '../src/graph/relationship-graph.js';
import type { GraphNode, GraphEdge, GraphPath } from '../src/model/types.js';

function createTestGraph() {
  const nodes: GraphNode[] = [
    { id: 'svc:checkout-api', type: 'component', name: 'checkout-api', aliases: ['checkout'], pathPrefixes: ['services/checkout'], isSample: true },
    { id: 'svc:payment-processing', type: 'service', name: 'payment-processing', aliases: ['payment-processor'], pathPrefixes: ['services/payment-processing'], isSample: true },
    { id: 'svc:ledger', type: 'service', name: 'ledger', aliases: ['payment-ledger'], pathPrefixes: ['services/ledger'], isSample: true },
    { id: 'pkg:redis', type: 'package', name: 'redis', aliases: [], isSample: true },
    { id: 'DEC-001', type: 'decision', name: 'DEC-001', aliases: ['PostgreSQL decision'], isSample: true },
    { id: 'DEC-002', type: 'decision', name: 'DEC-002', aliases: ['No Redis decision'], isSample: true },
  ];

  const edges: GraphEdge[] = [
    { id: 'e1', from: 'svc:checkout-api', type: 'depends_on', to: 'svc:payment-processing', isSample: true },
    { id: 'e2', from: 'svc:payment-processing', type: 'depends_on', to: 'svc:ledger', isSample: true },
    { id: 'e3', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-001', propagation: 'both', isSample: true },
    { id: 'e4', from: 'svc:ledger', type: 'governed_by', to: 'DEC-001', propagation: 'both', isSample: true },
    { id: 'e5', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-002', propagation: 'both', isSample: true },
  ];

  return new RelationshipGraph(nodes, edges);
}

describe('RelationshipGraph', () => {
  const graph = createTestGraph();

  it('should find direct governance path', () => {
    const paths = graph.findGoverningPaths(['svc:payment-processing']);
    expect(paths.length).toBeGreaterThan(0);
    const directPath = paths.find(p => p.decisionId === 'DEC-001' && p.isDirect);
    expect(directPath).toBeDefined();
    expect(directPath?.structuralHops).toBe(0);
    expect(directPath?.formatted).toContain('governed_by DEC-001');
  });

  it('should find transitive governance path via dependency', () => {
    const paths = graph.findGoverningPaths(['svc:checkout-api']);
    const transitivePath = paths.find(p => p.decisionId === 'DEC-001' && !p.isDirect);
    expect(transitivePath).toBeDefined();
    expect(transitivePath?.structuralHops).toBe(1);
    expect(transitivePath?.formatted).toContain('depends_on');
    expect(transitivePath?.formatted).toContain('governed_by DEC-001');
  });

  it('should return shortest path for each decision', () => {
    const paths = graph.findGoverningPaths(['svc:checkout-api']);
    const dec001Paths = paths.filter(p => p.decisionId === 'DEC-001');
    expect(dec001Paths.length).toBe(1); // Only shortest kept
    expect(dec001Paths[0]!.structuralHops).toBe(1);
  });

  it('should respect propagation mode: self', () => {
    // Add a decision with self propagation only
    const nodes: GraphNode[] = [
      { id: 'svc:a', type: 'service', name: 'svc-a', aliases: [], isSample: true },
      { id: 'svc:b', type: 'service', name: 'svc-b', aliases: [], isSample: true },
      { id: 'DEC-X', type: 'decision', name: 'DEC-X', aliases: [], isSample: true },
    ];
    const edges: GraphEdge[] = [
      { id: 'e1', from: 'svc:a', type: 'depends_on', to: 'svc:b', isSample: true },
      { id: 'e2', from: 'svc:b', type: 'governed_by', to: 'DEC-X', propagation: 'self', isSample: true },
    ];
    const g = new RelationshipGraph(nodes, edges);
    const paths = g.findGoverningPaths(['svc:a']);
    // With 'self' propagation, svc:a should NOT reach DEC-X via svc:b
    expect(paths.find(p => p.decisionId === 'DEC-X')).toBeUndefined();
  });

  it('should respect propagation mode: dependents', () => {
    const nodes: GraphNode[] = [
      { id: 'svc:a', type: 'service', name: 'svc-a', aliases: [], isSample: true },
      { id: 'svc:b', type: 'service', name: 'svc-b', aliases: [], isSample: true },
      { id: 'DEC-X', type: 'decision', name: 'DEC-X', aliases: [], isSample: true },
    ];
    const edges: GraphEdge[] = [
      { id: 'e1', from: 'svc:a', type: 'depends_on', to: 'svc:b', isSample: true },
      { id: 'e2', from: 'svc:b', type: 'governed_by', to: 'DEC-X', propagation: 'dependents', isSample: true },
    ];
    const g = new RelationshipGraph(nodes, edges);
    const paths = g.findGoverningPaths(['svc:a']);
    // With 'dependents', svc:a (which depends on svc:b) should reach DEC-X
    expect(paths.find(p => p.decisionId === 'DEC-X')).toBeDefined();
  });

  it('should respect propagation mode: dependencies', () => {
    const nodes: GraphNode[] = [
      { id: 'svc:a', type: 'service', name: 'svc-a', aliases: [], isSample: true },
      { id: 'svc:b', type: 'service', name: 'svc-b', aliases: [], isSample: true },
      { id: 'DEC-X', type: 'decision', name: 'DEC-X', aliases: [], isSample: true },
    ];
    const edges: GraphEdge[] = [
      { id: 'e1', from: 'svc:a', type: 'depends_on', to: 'svc:b', isSample: true },
      { id: 'e2', from: 'svc:a', type: 'governed_by', to: 'DEC-X', propagation: 'dependencies', isSample: true },
    ];
    const g = new RelationshipGraph(nodes, edges);
    const paths = g.findGoverningPaths(['svc:b']);
    // With 'dependencies', svc:b (which svc:a depends on) should reach DEC-X
    expect(paths.find(p => p.decisionId === 'DEC-X')).toBeDefined();
  });

  it('should handle cycles safely', () => {
    const nodes: GraphNode[] = [
      { id: 'svc:a', type: 'service', name: 'svc-a', aliases: [], isSample: true },
      { id: 'svc:b', type: 'service', name: 'svc-b', aliases: [], isSample: true },
      { id: 'DEC-X', type: 'decision', name: 'DEC-X', aliases: [], isSample: true },
    ];
    const edges: GraphEdge[] = [
      { id: 'e1', from: 'svc:a', type: 'depends_on', to: 'svc:b', isSample: true },
      { id: 'e2', from: 'svc:b', type: 'depends_on', to: 'svc:a', isSample: true }, // Cycle
      { id: 'e3', from: 'svc:a', type: 'governed_by', to: 'DEC-X', isSample: true },
    ];
    const g = new RelationshipGraph(nodes, edges);
    const paths = g.findGoverningPaths(['svc:a']);
    expect(paths.find(p => p.decisionId === 'DEC-X')).toBeDefined();
  });

  it('should resolve subject targets by component field', () => {
    const subject = {
      id: 'ISSUE-1',
      kind: 'jira_issue' as const,
      title: 'Test issue',
      description: 'Description',
      componentNames: ['payment-processing'],
      status: 'open' as const,
      isSample: true,
    };
    const targets = graph.resolveSubjectTargets(subject, [], []);
    expect(targets.find(t => t.nodeId === 'svc:payment-processing')).toBeDefined();
    expect(targets.find(t => t.nodeId === 'svc:payment-processing')?.matchedVia).toBe('component_field');
  });

  it('should resolve subject targets by path prefix', () => {
    const subject = {
      id: 'ISSUE-2',
      kind: 'jira_issue' as const,
      title: 'Test issue',
      description: 'Description',
      componentNames: [],
      status: 'open' as const,
      isSample: true,
    };
    const targets = graph.resolveSubjectTargets(subject, ['services/payment-processing/src/cache.ts'], []);
    expect(targets.find(t => t.nodeId === 'svc:payment-processing')).toBeDefined();
    expect(targets.find(t => t.nodeId === 'svc:payment-processing')?.matchedVia).toBe('path_prefix');
  });

  it('should resolve subject targets by package diff', () => {
    const subject = {
      id: 'ISSUE-3',
      kind: 'jira_issue' as const,
      title: 'Test issue',
      description: 'Description',
      componentNames: [],
      status: 'open' as const,
      isSample: true,
    };
    const targets = graph.resolveSubjectTargets(subject, [], [
      { name: 'redis', version: '4.6.0', rawSpec: '^4.6.0', intent: 'introduce', sourceFile: 'package.json', excerpt: 'redis' },
    ]);
    expect(targets.find(t => t.nodeId === 'pkg:redis')).toBeDefined();
    expect(targets.find(t => t.nodeId === 'pkg:redis')?.matchedVia).toBe('package_diff');
  });

  it('should resolve subject targets by text alias', () => {
    const subject = {
      id: 'ISSUE-4',
      kind: 'jira_issue' as const,
      title: 'Add redis caching to payment processing',
      description: 'We need redis for caching',
      componentNames: [],
      status: 'open' as const,
      isSample: true,
    };
    const targets = graph.resolveSubjectTargets(subject, [], []);
    const paymentTarget = targets.find(t => t.nodeId === 'svc:payment-processing');
    expect(paymentTarget).toBeDefined();
    expect(paymentTarget?.matchedVia).toBe('text_alias');
  });
});