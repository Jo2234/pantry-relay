import assert from 'node:assert/strict';
import test from 'node:test';
import { manifest, plan, sample, validate } from '../dist/planner.mjs';

const fresh = () => structuredClone(sample);
const quantity = (routes, from, to) =>
  routes.find(route => route.from === from && route.to === to)?.assigned ?? 0;

test('Bayside example reallocates scarce routes and moves all 26 crates', () => {
  const result = plan(fresh());
  assert.equal(result.assigned, 26);
  assert.equal(result.baselineAssigned, 18);
  assert.equal(result.requested, 28);
  assert.equal(quantity(result.transfers, 'market', 'north'), 8);
  assert.equal(quantity(result.transfers, 'harbor', 'park'), 10);
  assert.equal(quantity(result.transfers, 'river', 'west'), 6);
  assert.deepEqual(result.sites.map(site => site.assigned), [10, 10, 6]);
  assert.equal(result.crateMinutes, 322);
});

test('readiness plus travel time excludes late arrivals and admits exact cutoff', () => {
  const s = fresh();
  s.sites[2].close = '12:40';
  const constrained = plan(s);
  assert.equal(constrained.assigned, 20);
  assert.equal(constrained.assessed.at(-1).reason, 'Arrives 12:43, after 12:40 close');
  s.sites[2].close = '12:43';
  assert.equal(plan(s).assigned, 26);
});

test('disabled and zero-capacity routes remain explained', () => {
  const s = fresh();
  s.routes[0].capacity = 0;
  s.routes[5].enabled = false;
  const result = plan(s);
  assert.equal(result.assessed[0].reason, 'No capacity');
  assert.equal(result.assessed[5].reason, 'Paused');
  assert.equal(result.assigned, 18);
});

test('next-day, absent route, and zero-demand scenarios remain finite', () => {
  const s = fresh();
  s.donors[2].ready = '23:55';
  assert.match(plan(s).assessed[5].reason, /next day/);
  s.routes = [];
  assert.equal(plan(s).assigned, 0);
  s.sites.forEach(site => { site.crates = 0; });
  assert.equal(plan(s).requested, 0);
  assert.equal(plan(s).baselineAssigned, 0);
  assert.equal(manifest(s, plan(s)).trim().split('\r\n').length, 1);
});

test('validation rejects duplicate and dangling links, fractions, and invalid times', () => {
  let s = fresh();
  s.routes.push(s.routes[0]);
  assert.throws(() => validate(s), /occurs twice/);
  s = fresh();
  s.routes[0].from = 'missing';
  assert.throws(() => validate(s), /valid donor and pantry IDs/);
  s = fresh();
  s.donors[0].crates = 1.5;
  assert.throws(() => validate(s), /whole crates/);
  s = fresh();
  s.donors[0].ready = '24:00';
  assert.throws(() => validate(s), /HH:MM/);
  s = fresh();
  s.sites[1].id = s.sites[0].id;
  assert.throws(() => validate(s), /occurs twice/);
  assert.throws(() => validate(null), /scenario name/);
});

test('CSV quotes names, neutralizes spreadsheet formulas, and reports local times', () => {
  const s = fresh();
  s.donors[0].name = '=TEST("x,y")';
  const csv = manifest(s, plan(s));
  assert.ok(csv.includes(`"'=TEST(""x,y"")","Park Pantry","10","12:00","12:14","13:00"`));
  assert.equal(csv.trim().split('\r\n').length, 5);
});

function bruteForce(s) {
  let bestFlow = -1;
  let bestCost = Infinity;
  const donorUse = [0, 0];
  const siteUse = [0, 0];

  function walk(index, flow, cost) {
    if (index === s.routes.length) {
      if (flow > bestFlow || (flow === bestFlow && cost < bestCost)) {
        bestFlow = flow;
        bestCost = cost;
      }
      return;
    }
    const route = s.routes[index];
    const d = Number(route.from[1]);
    const p = Number(route.to[1]);
    const max = route.enabled ? Math.min(route.capacity,
      s.donors[d].crates - donorUse[d], s.sites[p].crates - siteUse[p]) : 0;
    for (let n = 0; n <= max; n++) {
      donorUse[d] += n;
      siteUse[p] += n;
      walk(index + 1, flow + n, cost + n * route.minutes);
      donorUse[d] -= n;
      siteUse[p] -= n;
    }
  }

  walk(0, 0, 0);
  return [bestFlow, bestCost];
}

test('both objectives match exhaustive search on 200 independently enumerated networks', () => {
  let seed = 1107;
  const next = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 200; i++) {
    const s = {
      name: 'Tiny network',
      donors: [0, 1].map(j => ({ id: 'd' + j, name: 'D' + j, crates: next(4), ready: '09:00' })),
      sites: [0, 1].map(j => ({ id: 'p' + j, name: 'P' + j, crates: next(4), close: '13:00' })),
      routes: [0, 1, 2, 3].map(j => ({
        from: 'd' + Math.floor(j / 2), to: 'p' + j % 2,
        capacity: next(3), enabled: next(5) !== 0, minutes: next(24)
      }))
    };
    const r = plan(s);
    assert.deepEqual([r.assigned, r.crateMinutes], bruteForce(s), `network ${i}`);
    assert.ok(r.assigned >= r.baselineAssigned);
  }
});
