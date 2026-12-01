export const sample = {
  name: 'Bayside Saturday pickups',
  donors: [
    { id: 'harbor', name: 'Harbor Grocer', crates: 12, ready: '12:00' },
    { id: 'market', name: 'Market Hall', crates: 8, ready: '12:25' },
    { id: 'river', name: 'Riverside Co-op', crates: 6, ready: '12:30' }
  ],
  sites: [
    { id: 'north', name: 'North Pantry', crates: 10, close: '13:30' },
    { id: 'park', name: 'Park Pantry', crates: 10, close: '13:00' },
    { id: 'west', name: 'West Pantry', crates: 8, close: '13:15' }
  ],
  routes: [
    { from: 'harbor', to: 'north', minutes: 8, capacity: 12, enabled: true },
    { from: 'harbor', to: 'park', minutes: 14, capacity: 12, enabled: true },
    { from: 'market', to: 'north', minutes: 11, capacity: 8, enabled: true },
    { from: 'market', to: 'park', minutes: 38, capacity: 8, enabled: true },
    { from: 'river', to: 'park', minutes: 10, capacity: 6, enabled: true },
    { from: 'river', to: 'west', minutes: 13, capacity: 6, enabled: true }
  ]
};

export const toMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const timeLabel = minutes =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function integer(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}
function name(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 64;
}
function id(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,24}$/.test(value);
}
function clock(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validate(input) {
  if (!name(input?.name)) throw Error('Use a scenario name of 1–64 characters.');
  for (const [kind, field] of [['donors', 'ready'], ['sites', 'close']]) {
    const list = input[kind];
    if (!Array.isArray(list) || !integer(list.length, 1, 12)) {
      throw Error(`Include 1–12 ${kind}.`);
    }
    const ids = new Set();
    for (const row of list) {
      if (!id(row?.id) || !name(row.name) || !integer(row.crates, 0, 500) || !clock(row[field])) {
        throw Error(`Each of the ${kind} needs a lowercase ID, a name, 0–500 whole crates, and an HH:MM time.`);
      }
      if (ids.has(row.id)) throw Error(`ID "${row.id}" occurs twice in ${kind}.`);
      ids.add(row.id);
    }
  }
  if (!Array.isArray(input.routes) || input.routes.length > 144) throw Error('Include up to 144 routes.');
  const donorIds = new Set(input.donors.map(donor => donor.id));
  const siteIds = new Set(input.sites.map(site => site.id));
  const pairs = new Set();
  for (const route of input.routes) {
    if (!donorIds.has(route?.from) || !siteIds.has(route.to)
        || !integer(route.minutes, 0, 720) || !integer(route.capacity, 0, 500)
        || typeof route.enabled !== 'boolean') {
      throw Error('Each route needs valid donor and pantry IDs, 0–720 whole minutes, 0–500 whole crates, and an enabled flag.');
    }
    const key = `${route.from}/${route.to}`;
    if (pairs.has(key)) throw Error(`Route "${key}" occurs twice.`);
    pairs.add(key);
  }
  return {
    name: input.name.trim(),
    donors: input.donors.map(({ id, name, crates, ready }) => ({ id, name: name.trim(), crates, ready })),
    sites: input.sites.map(({ id, name, crates, close }) => ({ id, name: name.trim(), crates, close })),
    routes: input.routes.map(({ from, to, minutes, capacity, enabled }) => ({ from, to, minutes, capacity, enabled }))
  };
}

function addEdge(graph, from, to, remaining, cost) {
  const forward = { to, remaining, cost, reverse: graph[to].length };
  const backward = { to: from, remaining: 0, cost: -cost, reverse: graph[from].length };
  graph[from].push(forward);
  graph[to].push(backward);
  return forward;
}

function allocate(donors, sites, routes) {
  const sink = 1 + donors.length + sites.length;
  const graph = Array.from({ length: sink + 1 }, () => []);
  donors.forEach((donor, i) => addEdge(graph, 0, i + 1, donor.crates, 0));
  sites.forEach((site, i) => addEdge(graph, 1 + donors.length + i, sink, site.crates, 0));
  const references = routes.map(route =>
    addEdge(graph, route.donorIndex + 1, route.siteIndex + 1 + donors.length, route.capacity, route.minutes));

  // Reverse edges let a later crate displace an earlier assignment. Bellman–Ford
  // tracks the lowest marginal cost even when a reverse edge has negative cost.
  for (;;) {
    const distance = Array(graph.length).fill(Infinity);
    const previous = Array(graph.length);
    distance[0] = 0;
    for (let pass = 0; pass < graph.length - 1; pass++) {
      let changed = false;
      graph.forEach((edges, from) => edges.forEach((edge, index) => {
        const nextCost = distance[from] + edge.cost;
        if (edge.remaining > 0 && nextCost < distance[edge.to]) {
          distance[edge.to] = nextCost;
          previous[edge.to] = { from, index };
          changed = true;
        }
      }));
      if (!changed) break;
    }
    if (!previous[sink]) break;
    const path = [];
    for (let cursor = sink; cursor !== 0;) {
      const { from, index } = previous[cursor];
      path.push(graph[from][index]);
      cursor = from;
    }
    const quantity = Math.min(...path.map(edge => edge.remaining));
    for (const edge of path) {
      edge.remaining -= quantity;
      graph[edge.to][edge.reverse].remaining += quantity;
    }
  }
  return routes.map((route, i) => ({ ...route, assigned: route.capacity - references[i].remaining }))
    .filter(route => route.assigned > 0);
}

function nearestFirst(donors, sites, routes) {
  const supply = donors.map(donor => donor.crates);
  const demand = sites.map(site => site.crates);
  const ranked = [...routes].sort((a, b) => a.donorIndex - b.donorIndex || a.minutes - b.minutes);
  return ranked.flatMap(route => {
    const { donorIndex, siteIndex, capacity } = route;
    const assigned = Math.min(supply[donorIndex], demand[siteIndex], capacity);
    supply[donorIndex] -= assigned;
    demand[siteIndex] -= assigned;
    return assigned > 0 ? [{ ...route, assigned }] : [];
  });
}

export function plan(input) {
  const { donors, sites, routes } = validate(input);
  const assessed = routes.map(route => {
    const donorIndex = donors.findIndex(donor => donor.id === route.from);
    const siteIndex = sites.findIndex(site => site.id === route.to);
    const arrival = toMinutes(donors[donorIndex].ready) + route.minutes;
    const close = toMinutes(sites[siteIndex].close);
    const reason = !route.enabled ? 'Paused' : !route.capacity ? 'No capacity'
      : arrival > close ? `Arrives ${arrival < 1440 ? timeLabel(arrival) : 'next day'}, after ${timeLabel(close)} close` : '';
    return { ...route, donorIndex, siteIndex, arrival, reason };
  });
  const usable = assessed.filter(route => !route.reason);
  const transfers = allocate(donors, sites, usable);
  const baseline = nearestFirst(donors, sites, usable);
  const assigned = transfers.reduce((total, route) => total + route.assigned, 0);
  const supplied = donors.reduce((total, donor) => total + donor.crates, 0);
  const requested = sites.reduce((total, site) => total + site.crates, 0);
  return {
    assessed, transfers, baseline, assigned, supplied, requested,
    baselineAssigned: baseline.reduce((total, route) => total + route.assigned, 0),
    crateMinutes: transfers.reduce((total, route) => total + route.assigned * route.minutes, 0),
    sites: sites.map((site, index) => ({
      ...site,
      assigned: transfers.filter(route => route.siteIndex === index).reduce((total, route) => total + route.assigned, 0)
    }))
  };
}

function csvCell(value) {
  const str = String(value);
  const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/u.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function manifest(input, result) {
  const rows = [['Donor', 'Pantry', 'Crates', 'Ready time', 'Est. arrival', 'Pantry closes']];
  for (const route of result.transfers) {
    const donor = input.donors[route.donorIndex];
    const site = input.sites[route.siteIndex];
    rows.push([donor.name, site.name, route.assigned, donor.ready, timeLabel(route.arrival), site.close]);
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
