import { describe, it, expect, beforeEach, vi } from 'vitest';

const kvsState = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  jiraStatus: 200,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      const val = kvsState.map.get(key);
      return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
    }),
    set: vi.fn(async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && kvsState.map.has(key)) {
        throw new Error(`KEY_EXISTS: ${key}`);
      }
      kvsState.map.set(key, JSON.parse(JSON.stringify(value)));
    }),
    delete: vi.fn(async (key: string) => {
      kvsState.map.delete(key);
    }),
  },
}));

function jiraResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function mockRequestJira(route: unknown) {
  const path = String(route ?? '');
  if (path.includes('/rest/api/3/myself')) {
    return jiraResponse(200, { accountId: 'acc-alice', displayName: 'Alice' });
  }
  return jiraResponse(kvsState.jiraStatus, { errorMessages: ['simulated'] });
}

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({ requestJira: vi.fn(mockRequestJira) }),
    asUser: () => ({ requestJira: vi.fn(mockRequestJira) }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
}));

import { handler } from '../resolvers/index';
import { askTicket } from '../rovo/actions';

async function call(functionKey: string, payload: Record<string, unknown> = {}) {
  return handler(
    { call: { functionKey, payload }, context: {} },
    { principal: { accountId: 'acc-alice' } },
  );
}

function orgKeys(): string[] {
  return [...kvsState.map.keys()].filter((k) => k.startsWith('org:'));
}

describe('Part 2: real vs sample data isolation', () => {
  beforeEach(() => {
    kvsState.map.clear();
    kvsState.jiraStatus = 200;
  });

  it('1. connected mode cold start is empty and never falls back to sample data', async () => {
    const overview = (await call('getDashboardOverview')) as { decisions: unknown[] };
    expect(overview.decisions).toHaveLength(0);
  });

  it('2. a failed Jira API request does not yield a sample-based answer', async () => {
    kvsState.jiraStatus = 500;
    await expect(askTicket({ issueKey: 'PAY-101' })).rejects.toThrow();
  });

  it('4/5. demo records are not visible in connected mode and are not merged', async () => {
    const demo = (await call('getDashboardOverview', { mode: 'demo' })) as {
      decisions: Array<{ isSample?: boolean }>;
    };
    expect(demo.decisions.length).toBeGreaterThan(0);
    const connected = (await call('getDashboardOverview')) as { decisions: unknown[] };
    expect(connected.decisions).toHaveLength(0);
  });

  it('6. empty real datasets remain empty (history has no sample decisions)', async () => {
    await call('getDashboardOverview', { mode: 'demo' });
    const history = (await call('getDecisionsHistory')) as unknown[] | { decisions?: unknown[] };
    const list = Array.isArray(history) ? history : (history.decisions ?? []);
    expect(list).toHaveLength(0);
  });

  it('7. permission failure (403) is reported, not masked', async () => {
    kvsState.jiraStatus = 403;
    await expect(askTicket({ issueKey: 'PAY-101' })).rejects.toThrow();
  });

  it('8. cold start does not write demo records into org storage', async () => {
    await call('getDashboardOverview');
    await call('getDashboardOverview', { mode: 'demo' });
    const keys = orgKeys();
    for (const k of keys) {
      expect(JSON.stringify(kvsState.map.get(k))).not.toContain('"isSample":true');
    }
    expect(keys.filter((k) => k.startsWith('org:v'))).toHaveLength(0);
  });

  it('9. explicit demo mode still works', async () => {
    const demo = (await call('getDashboardOverview', { mode: 'demo' })) as {
      decisions: Array<{ id: string }>;
    };
    expect(demo.decisions.map((d) => d.id)).toEqual(expect.arrayContaining(['DEC-001', 'DEC-002']));
  });
});
