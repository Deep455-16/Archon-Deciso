import * as core from '@adrkit/core';
import * as ev from '@adrkit/evaluator';

const mk = (id, status, date, affects, extra = {}) => ({
  path: `memory/${id}.md`,
  body: '',
  frontmatter: core.AdrFrontmatter.parse({
    id, title: `SAMPLE decision ${id}`, status, date,
    deciders: ['@sample-arch'], affects, ...extra,
  }),
});
const records = [
  mk('0001', 'accepted', '2026-01-10', [{ type: 'path', pattern: 'services/payment-processing/**' }]),
  mk('0002', 'accepted', '2026-02-01', [
    { type: 'package', pattern: 'redis' },
    { type: 'path', pattern: 'services/payment-processing/**' }]),
  mk('0003', 'superseded', '2026-01-01', [{ type: 'path', pattern: 'db/**' }], { supersededBy: '0004' }),
  mk('0004', 'accepted', '2026-06-01', [{ type: 'path', pattern: 'db/**' }], { supersedes: ['0003'] }),
];
const out = {};
out.exports = { core: Object.keys(core).length, evaluator: Object.keys(ev).length };
const r = core.resolveAffects({
  records,
  changedFiles: ['services/payment-processing/src/cache.ts'],
  snapshots: { changedDependencies: [{ name: 'redis', version: '4.6.0' }] },
});
out.affects = r.matches.map(m => [m.recordId, m.firedMatchers.map(f => f.type + ':' + f.pattern)]);
// direction-blindness probe: a REMOVED redis is reported identically (no add/remove flag exists)
out.packageRangeProbe = [
  core.matchPackagePattern('redis@>=4', [{ name: 'redis', version: '4.6.0' }]),
  core.matchPackagePattern('redis@>=5', [{ name: 'redis', version: '4.6.0' }]),
];
const byId = new Map(records.map(x => [x.frontmatter.id, x]));
out.asOf = ['2026-03-01', '2026-07-01'].map(d => [d, records.map(x => [x.frontmatter.id, core.standingAsOf(x.frontmatter.status, core.decisionWindowFor(x, byId), d)])]);
out.review = typeof core.approveAdrSource + '/' + typeof core.objectAdrSource;
out.canonical = core.fingerprintOf ? 'fingerprintOf ok' : 'no';
out.evaluatePass0 = typeof ev.evaluatePass0;
console.log(JSON.stringify(out, null, 1));
console.log('node', process.version);
