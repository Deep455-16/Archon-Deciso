import type {
  ChangeSubject,
  ExtractedDependencyChange,
  GraphEdge,
  GraphEdgeType,
  GraphNode,
  GraphPath,
  GraphStep,
  PropagationMode,
  ResolvedSubjectTarget,
} from '../model/types.js';

const STRUCTURAL_EDGES: ReadonlySet<GraphEdgeType> = new Set([
  'depends_on',
  'deployed_with',
  'owns',
]);

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-');
}

function normalizePhrase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function relationLabelFor(edgeType: GraphEdgeType, direction: 'outbound' | 'inbound'): string {
  if (direction === 'outbound') {
    return edgeType;
  }
  switch (edgeType) {
    case 'depends_on':
      return 'depended_on_by';
    case 'owns':
      return 'owned_by';
    case 'deployed_with':
      return 'deployed_with';
    case 'governed_by':
      return 'governs';
  }
}

function formatCommaPath(steps: readonly GraphStep[]): string {
  const first = steps[0];
  if (!first) return '';
  const parts: string[] = [first.fromName];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step) continue;
    if (i === steps.length - 1 && step.edgeType === 'governed_by') {
      parts.push(`governed_by ${step.toName}`);
    } else {
      parts.push(step.relationLabel, step.toName);
    }
  }
  return parts.join(', ');
}

function formatArrowPath(steps: readonly GraphStep[]): string {
  const first = steps[0];
  if (!first) return '';
  let acc = first.fromName;
  for (const step of steps) {
    acc += ` —${step.relationLabel}→ ${step.toName}`;
  }
  return acc;
}

function allowsPropagation(
  mode: PropagationMode,
  structuralSteps: readonly GraphStep[],
): boolean {
  if (structuralSteps.length === 0) {
    return true;
  }
  if (mode === 'self') {
    return false;
  }
  if (mode === 'both') {
    return true;
  }
  const allOutbound = structuralSteps.every((s) => s.traversalDirection === 'outbound');
  const allInbound = structuralSteps.every((s) => s.traversalDirection === 'inbound');
  if (mode === 'dependents') {
    // X -> depends_on -> GovernedNode means X is a dependent of GovernedNode (outbound walk from X)
    return allOutbound;
  }
  // mode === 'dependencies': GovernedNode -> depends_on -> Y means walking inbound from Y to GovernedNode
  return allInbound;
}

export class RelationshipGraph {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<string, GraphEdge>();
  private readonly outbound = new Map<string, GraphEdge[]>();
  private readonly inbound = new Map<string, GraphEdge[]>();

  public constructor(
    initialNodes: readonly GraphNode[] = [],
    initialEdges: readonly GraphEdge[] = [],
  ) {
    for (const node of initialNodes) {
      this.upsertNode(node);
    }
    for (const edge of initialEdges) {
      this.upsertEdge(edge);
    }
  }

  public upsertNode(node: GraphNode): void {
    this.nodes.set(node.id, node);
  }

  public upsertEdge(edge: GraphEdge): void {
    const existing = this.edges.get(edge.id);
    if (existing) {
      this.removeEdge(existing.id);
    }
    this.edges.set(edge.id, edge);
    const outList = this.outbound.get(edge.from) ?? [];
    outList.push(edge);
    outList.sort((a, b) => a.id.localeCompare(b.id));
    this.outbound.set(edge.from, outList);

    const inList = this.inbound.get(edge.to) ?? [];
    inList.push(edge);
    inList.sort((a, b) => a.id.localeCompare(b.id));
    this.inbound.set(edge.to, inList);
  }

  public removeEdge(edgeId: string): void {
    const existing = this.edges.get(edgeId);
    if (!existing) return;
    this.edges.delete(edgeId);
    const outList = this.outbound.get(existing.from);
    if (outList) {
      this.outbound.set(
        existing.from,
        outList.filter((e) => e.id !== edgeId),
      );
    }
    const inList = this.inbound.get(existing.to);
    if (inList) {
      this.inbound.set(
        existing.to,
        inList.filter((e) => e.id !== edgeId),
      );
    }
  }

  public getNode(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  public listNodes(): readonly GraphNode[] {
    return [...this.nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  public listEdges(): readonly GraphEdge[] {
    return [...this.edges.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  public getOutboundEdges(nodeId: string): readonly GraphEdge[] {
    return this.outbound.get(nodeId) ?? [];
  }

  public getInboundEdges(nodeId: string): readonly GraphEdge[] {
    return this.inbound.get(nodeId) ?? [];
  }

  /**
   * Computes how many distinct non-decision nodes transitively depend on or deploy with `nodeId`.
   * Used for concrete blast-radius badges.
   */
  public inboundDependentCount(nodeId: string, maxHops = 3): number {
    const visited = new Set<string>([nodeId]);
    let frontier: string[] = [nodeId];
    for (let hop = 0; hop < maxHops && frontier.length > 0; hop += 1) {
      const next: string[] = [];
      for (const current of frontier) {
        for (const edge of this.getInboundEdges(current)) {
          if (edge.type !== 'depends_on' && edge.type !== 'deployed_with') continue;
          if (!visited.has(edge.from)) {
            visited.add(edge.from);
            next.push(edge.from);
          }
        }
      }
      frontier = next;
    }
    visited.delete(nodeId);
    return visited.size;
  }

  /**
   * Cycle-safe breadth-first traversal from one or more subject target nodes to governing decisions.
   * Returns the shortest explicit `GraphPath` for each `(startNodeId, decisionId)` pair.
   */
  public findGoverningPaths(
    startNodeIds: readonly string[],
    options: { readonly maxHops?: number } = {},
  ): readonly GraphPath[] {
    const maxHops = options.maxHops ?? 3;
    const bestByKey = new Map<string, GraphPath>();

    for (const startId of startNodeIds) {
      const startNode = this.nodes.get(startId);
      if (!startNode) continue;

      interface QueueItem {
        readonly currentId: string;
        readonly structuralSteps: readonly GraphStep[];
        readonly visitedNodes: ReadonlySet<string>;
      }

      const queue: QueueItem[] = [
        {
          currentId: startId,
          structuralSteps: [],
          visitedNodes: new Set([startId]),
        },
      ];

      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;

        const currentNode = this.nodes.get(item.currentId);
        const currentName = currentNode?.name ?? item.currentId;

        // Check all `governed_by` edges leaving `item.currentId`
        for (const govEdge of this.getOutboundEdges(item.currentId)) {
          if (govEdge.type !== 'governed_by') continue;
          const mode: PropagationMode = govEdge.propagation ?? 'both';
          if (!allowsPropagation(mode, item.structuralSteps)) continue;

          const decisionNode = this.nodes.get(govEdge.to);
          const decisionId = decisionNode?.name ?? govEdge.to;
          const pairKey = `${startId}\0${decisionId}`;
          if (bestByKey.has(pairKey)) {
            // BFS guarantees first discovery has minimal structuralHops
            continue;
          }

          const terminalStep: GraphStep = {
            from: item.currentId,
            fromName: currentName,
            edgeType: 'governed_by',
            traversalDirection: 'outbound',
            relationLabel: 'governed_by',
            to: govEdge.to,
            toName: decisionId,
          };
          const allSteps = [...item.structuralSteps, terminalStep];
          bestByKey.set(pairKey, {
            startNodeId: startId,
            startNodeName: startNode.name,
            governedNodeId: item.currentId,
            decisionId,
            structuralHops: item.structuralSteps.length,
            isDirect: item.structuralSteps.length === 0,
            steps: allSteps,
            formatted: formatCommaPath(allSteps),
            arrowFormatted: formatArrowPath(allSteps),
          });
        }

        if (item.structuralSteps.length >= maxHops) {
          continue;
        }

        // Expand outbound structural edges
        for (const outEdge of this.getOutboundEdges(item.currentId)) {
          if (!STRUCTURAL_EDGES.has(outEdge.type)) continue;
          if (item.visitedNodes.has(outEdge.to)) continue;
          const nextNode = this.nodes.get(outEdge.to);
          if (!nextNode || nextNode.type === 'decision') continue;

          const nextVisited = new Set(item.visitedNodes);
          nextVisited.add(outEdge.to);
          queue.push({
            currentId: outEdge.to,
            structuralSteps: [
              ...item.structuralSteps,
              {
                from: item.currentId,
                fromName: currentName,
                edgeType: outEdge.type,
                traversalDirection: 'outbound',
                relationLabel: relationLabelFor(outEdge.type, 'outbound'),
                to: outEdge.to,
                toName: nextNode.name,
              },
            ],
            visitedNodes: nextVisited,
          });
        }

        // Expand inbound structural edges
        for (const inEdge of this.getInboundEdges(item.currentId)) {
          if (!STRUCTURAL_EDGES.has(inEdge.type)) continue;
          if (item.visitedNodes.has(inEdge.from)) continue;
          const prevNode = this.nodes.get(inEdge.from);
          if (!prevNode || prevNode.type === 'decision') continue;

          const nextVisited = new Set(item.visitedNodes);
          nextVisited.add(inEdge.from);
          queue.push({
            currentId: inEdge.from,
            structuralSteps: [
              ...item.structuralSteps,
              {
                from: item.currentId,
                fromName: currentName,
                edgeType: inEdge.type,
                traversalDirection: 'inbound',
                relationLabel: relationLabelFor(inEdge.type, 'inbound'),
                to: inEdge.from,
                toName: prevNode.name,
              },
            ],
            visitedNodes: nextVisited,
          });
        }
      }
    }

    return [...bestByKey.values()].sort(
      (a, b) =>
        a.structuralHops - b.structuralHops ||
        a.decisionId.localeCompare(b.decisionId) ||
        a.startNodeId.localeCompare(b.startNodeId),
    );
  }

  /**
   * Maps a Jira issue or unified diff onto typed graph nodes deterministically.
   */
  public resolveSubjectTargets(
    subject: ChangeSubject,
    changedFiles: readonly string[],
    depChanges: readonly ExtractedDependencyChange[],
  ): readonly ResolvedSubjectTarget[] {
    const resolved = new Map<string, ResolvedSubjectTarget>();
    const candidateNodes = this.listNodes().filter(
      (n) => n.type !== 'decision' && n.type !== 'jira_issue' && n.type !== 'pull_request',
    );

    // 1. Explicit Jira component field matches
    const compNames = subject.componentNames ?? [];
    for (const rawComp of compNames) {
      const normComp = normalizeKey(rawComp);
      const phraseComp = normalizePhrase(rawComp);
      for (const node of candidateNodes) {
        const keys = [node.id, node.name, ...node.aliases].map(normalizeKey);
        const phrases = [node.name, ...node.aliases].map(normalizePhrase);
        if (keys.includes(normComp) || phrases.includes(phraseComp)) {
          if (!resolved.has(node.id)) {
            resolved.set(node.id, {
              nodeId: node.id,
              nodeName: node.name,
              nodeType: node.type,
              matchedVia: 'component_field',
              evidence: `Component field "${rawComp}"`,
            });
          }
        }
      }
    }

    // 2. Changed file path prefix matches
    for (const file of changedFiles) {
      const cleanFile = file.replace(/\\/g, '/').replace(/^\.\//, '');
      for (const node of candidateNodes) {
        const prefixes = node.pathPrefixes ?? [];
        for (const prefix of prefixes) {
          const cleanPrefix = prefix.replace(/\\/g, '/').replace(/^\.\//, '');
          if (
            cleanFile === cleanPrefix ||
            cleanFile.startsWith(cleanPrefix.endsWith('/') ? cleanPrefix : `${cleanPrefix}/`)
          ) {
            if (!resolved.has(node.id)) {
              resolved.set(node.id, {
                nodeId: node.id,
                nodeName: node.name,
                nodeType: node.type,
                matchedVia: 'path_prefix',
                evidence: `Changed path "${cleanFile}" under "${cleanPrefix}"`,
              });
            }
          }
        }
      }
    }

    // 3. Package diff matches against package nodes in the graph
    for (const dep of depChanges) {
      const normDep = normalizeKey(dep.name);
      for (const node of candidateNodes) {
        if (node.type !== 'package') continue;
        const keys = [node.name, ...node.aliases].map(normalizeKey);
        if (keys.includes(normDep) && !resolved.has(node.id)) {
          resolved.set(node.id, {
            nodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            matchedVia: 'package_diff',
            evidence: `Manifest dependency "${dep.name}@${dep.rawSpec}" (${dep.intent})`,
          });
        }
      }
    }

    // 4. Lexical alias match in title/description for services, components, and repos
    const fullPhrase = ` ${normalizePhrase(`${subject.title} ${subject.description}`)} `;
    for (const node of candidateNodes) {
      if (node.type === 'package' || resolved.has(node.id)) continue;
      const surfaceTerms = [node.name, ...node.aliases]
        .map(normalizePhrase)
        .filter((s) => s.length >= 3);
      for (const term of surfaceTerms) {
        if (fullPhrase.includes(` ${term} `)) {
          resolved.set(node.id, {
            nodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            matchedVia: 'text_alias',
            evidence: `Text mention "${term}"`,
          });
          break;
        }
      }
    }

    return [...resolved.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  }
}
