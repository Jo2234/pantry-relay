import { manifest, plan, sample, timeLabel, validate } from './planner.mjs';

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-tab]')];
let scenario = structuredClone(sample);
let source = 'Synthetic example';
let active = 'donors';
let result;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function notice(text = '') {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}

function download(filename, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  notice(`Downloaded ${filename}.`);
}

function control(row, key, label, context, type, maximum) {
  const group = element('label', null, 'field');
  group.append(element('span', label));
  const input = element('input');
  input.type = type;
  input.setAttribute('aria-label', `${context} ${label.toLowerCase()}`);
  input.required = true;
  input.value = row[key];
  if (type === 'number') {
    input.min = '0';
    input.max = maximum;
    input.step = '1';
    input.inputMode = 'numeric';
  }
  input.addEventListener('input', updateDownloadState);
  input.addEventListener('change', () => {
    if (!input.checkValidity()) {
      input.reportValidity();
      notice('Fix the highlighted input to update the plan and enable downloads.');
      return;
    }
    row[key] = type === 'number' ? input.valueAsNumber : input.value;
    notice();
    renderPlan();
  });
  group.append(input);
  return group;
}

function donorOrSite(row) {
  const donor = active === 'donors';
  const block = element('article', null, 'edit-row');
  block.append(element('h3', row.name));
  const fields = element('div', null, 'fields');
  fields.append(
    control(row, 'crates', donor ? 'Crates available' : 'Crates requested', row.name, 'number', 500),
    control(row, donor ? 'ready' : 'close', donor ? 'Ready at' : 'Closes at', row.name, 'time')
  );
  block.append(fields);
  return block;
}

function routeEditor(row, index) {
  const donor = scenario.donors.find(item => item.id === row.from);
  const site = scenario.sites.find(item => item.id === row.to);
  const context = `${donor.name} to ${site.name}`;
  const block = element('article', null, 'edit-row route-editor');
  const heading = element('div', null, 'route-heading');
  const label = element('label', null, 'check');
  const toggle = element('input');
  toggle.type = 'checkbox';
  toggle.checked = row.enabled;
  toggle.setAttribute('aria-label', `Enable ${context}`);
  toggle.addEventListener('change', () => {
    row.enabled = toggle.checked;
    notice();
    renderPlan();
  });
  label.append(toggle, element('span', 'Enabled'));
  heading.append(element('h3', context), label);
  const fields = element('div', null, 'fields');
  fields.append(control(row, 'minutes', 'Transit minutes', context, 'number', 720),
    control(row, 'capacity', 'Capacity', context, 'number', 500));
  const status = element('p', null, 'route-status');
  status.dataset.routeStatus = index;
  block.append(heading, fields, status);
  return block;
}

function renderEditor() {
  const list = scenario[active];
  $('editor').replaceChildren(...list.map(active === 'routes' ? routeEditor : donorOrSite));
  if (list.length === 0) $('editor').append(element('p', 'No routes are listed. Import a scenario to add routes.', 'empty'));
  updateRouteStatuses();
}

function updateRouteStatuses() {
  for (const label of $('editor').querySelectorAll('[data-route-status]')) {
    const route = result.assessed[Number(label.dataset.routeStatus)];
    label.classList.toggle('blocked', Boolean(route.reason));
    label.textContent = route.reason || `Arrives at ${timeLabel(route.arrival)}`;
  }
}

function updateDownloadState() {
  const invalid = Boolean($('editor').querySelector('input:invalid'));
  $('export').disabled = invalid || !result.transfers.length;
  $('save').disabled = invalid;
}

function metric(label, amount, description, featured = false) {
  const tile = element('div', null, featured ? 'metric featured' : 'metric');
  tile.append(element('span', label, 'metric-label'), element('strong', amount), element('span', description, 'metric-note'));
  return tile;
}

function renderManifest() {
  if (!result.transfers.length) {
    $('manifest').replaceChildren(element('p', 'No feasible transfers. Check demand, route capacity, and receiving times.', 'empty'));
    return;
  }
  const table = element('table');
  table.setAttribute('aria-describedby', 'plan-description');
  const labels = ['Transfer', 'Crates', 'Ready', 'Est. arrival'];
  const headings = element('tr');
  for (const text of labels) {
    const th = element('th', text);
    th.scope = 'col';
    headings.append(th);
  }
  table.append(element('thead'));
  table.tHead.append(headings);
  const body = element('tbody');
  for (const route of result.transfers) {
    const donor = scenario.donors[route.donorIndex];
    const site = scenario.sites[route.siteIndex];
    const tr = element('tr');
    const transfer = element('td', null, 'transfer');
    transfer.append(element('strong', donor.name), element('span', `to ${site.name}`));
    tr.append(transfer, element('td', route.assigned, 'quantity'),
      element('td', donor.ready), element('td', timeLabel(route.arrival)));
    body.append(tr);
  }
  table.append(body);
  $('manifest').replaceChildren(table);
}

function renderCoverage() {
  $('coverage').replaceChildren(...result.sites.map(site => {
    const row = element('div', null, 'coverage-row');
    const heading = element('div', null, 'coverage-heading');
    heading.append(element('span', site.name), element('strong', `${site.assigned} / ${site.crates}`));
    const bar = element('div', null, 'coverage-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = element('div');
    fill.style.width = `${site.crates ? site.assigned / site.crates * 100 : 0}%`;
    bar.append(fill);
    row.append(heading, bar);
    return row;
  }));
}

function renderPlan() {
  result = plan(scenario);
  const gain = result.assigned - result.baselineAssigned;
  $('metrics').replaceChildren(
    metric('Crates assigned', result.assigned, `of ${result.supplied} available`, true),
    metric('Nearest first', result.baselineAssigned, gain ? `Planner moves ${gain} more` : 'Same crate total'),
    metric('Unmet demand', result.requested - result.assigned, `of ${result.requested} requested`)
  );
  renderManifest();
  renderCoverage();
  updateRouteStatuses();
  updateDownloadState();
}

function showScenario() {
  $('scenario-name').textContent = scenario.name;
  $('scenario-type').textContent = source;
  for (const button of tabs) button.setAttribute('aria-pressed', String(button.dataset.tab === active));
  result = plan(scenario);
  renderEditor();
  renderPlan();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    if ($('editor').querySelector('input:invalid')) {
      notice('Fix the highlighted input before switching sections.');
      $('editor').querySelector('input:invalid').reportValidity();
      return;
    }
    active = tab.dataset.tab;
    for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab));
    renderEditor();
    updateDownloadState();
  });
}

$('reset').addEventListener('click', () => {
  scenario = structuredClone(sample);
  source = 'Synthetic example';
  active = 'donors';
  notice('Restored the Bayside example.');
  showScenario();
});

$('load').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  if (!file) return;
  $('file').value = '';
  $('load').disabled = true;
  $('reset').disabled = true;
  try {
    if (file.size > 256_000) throw Error('Choose a JSON file under 256 KB.');
    scenario = validate(JSON.parse(await file.text()));
    source = 'Imported scenario';
    active = 'donors';
    notice(`Loaded ${scenario.name}.`);
    showScenario();
  } catch (error) {
    notice(`Could not import. ${error.message}`);
  } finally {
    $('load').disabled = false;
    $('reset').disabled = false;
  }
});

$('save').addEventListener('click', () =>
  download('pantry-relay-scenario.json', JSON.stringify(scenario, null, 2) + '\n', 'application/json'));
$('export').addEventListener('click', () =>
  download('pantry-relay-dispatch.csv', manifest(scenario, result), 'text/csv;charset=utf-8'));

showScenario();
