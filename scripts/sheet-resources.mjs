// Character-sheet resources for the agent DM (2024 Roll20 sheet, dnd2024byroll20): pure rules behind
// the roll20-dm-agent tools get_sheet_resources, update_sheet_resource and take_rest. The server reads
// the fields, these functions decide the writes, and the server reads every write back.
//
// Field names, verified live on the test campaign (2026-12-03):
//   lvl<N>_slots_total / lvl<N>_slots_expended   spell slots, N = 1..9
//   hit_dice (current) / hit_dice_max             hit point dice left / total
//   hp_temp, inspiration (0/1), exhaustion (may be blank)
//   deathsave_succ1..3, deathsave_fail1..3        checkboxes (0/1)
//   repeating_resource_$N_name/current/max/reset  class resources (Rage...), reset "short" or "long"
// A field the sheet doesn't have comes back as a "&{template:error}" string, not as a failure.
// Writes: plain fields via setSheetItem; class-resource rows only via the computed property
// repeating_resource with args [row, "current", value] (the server does this).

export const SLOT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const MAX_RESOURCE_ROWS = 12;
const SAVE_BOXES = [1, 2, 3];

export const isSheetError = value => typeof value === 'string' && value.startsWith('&{template:error}');
const num = value => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' && !isSheetError(value) ? Number(value) : NaN);
const present = value => value !== null && value !== undefined && value !== '' && !isSheetError(value);

// Every field a snapshot needs, for one getSheetItem read.
export function snapshotFields() {
  return [
    ...SLOT_LEVELS.flatMap(n => [`lvl${n}_slots_total`, `lvl${n}_slots_expended`]),
    'hit_dice', 'hit_dice_max', 'hp_temp', 'inspiration', 'exhaustion',
    ...SAVE_BOXES.flatMap(n => [`deathsave_succ${n}`, `deathsave_fail${n}`]),
    ...Array.from({ length: MAX_RESOURCE_ROWS }, (_, i) => ['name', 'current', 'max', 'reset'].map(f => `repeating_resource_$${i}_${f}`)).flat(),
  ];
}

// The raw values as the resources the agent talks about.
export function readSnapshot(values) {
  const slots = {};
  for (const n of SLOT_LEVELS) {
    const total = num(values[`lvl${n}_slots_total`]);
    if (total > 0) slots[n] = { total, expended: Math.max(0, num(values[`lvl${n}_slots_expended`]) || 0) };
  }
  const resources = [];
  for (let i = 0; i < MAX_RESOURCE_ROWS; i++) {
    const name = values[`repeating_resource_$${i}_name`];
    if (!present(name)) continue;
    resources.push({ row: i, name: String(name), current: num(values[`repeating_resource_$${i}_current`]),
      max: num(values[`repeating_resource_$${i}_max`]), reset: present(values[`repeating_resource_$${i}_reset`]) ? String(values[`repeating_resource_$${i}_reset`]) : null });
  }
  const boxes = kind => SAVE_BOXES.filter(n => num(values[`deathsave_${kind}${n}`]) > 0).length;
  return {
    slots, resources,
    hitDice: { current: num(values.hit_dice), max: num(values.hit_dice_max) },
    tempHp: num(values.hp_temp) || 0,
    inspiration: num(values.inspiration) > 0,
    exhaustion: present(values.exhaustion) ? num(values.exhaustion) : 0,
    deathSaves: { successes: boxes('succ'), failures: boxes('fail') },
  };
}

// One change: { use } spends, { regain } gets back (never past the maximum), { set } sets outright.
function applyChange(change, current, max, what) {
  const keys = ['use', 'regain', 'set'].filter(k => change[k] !== undefined);
  if (keys.length !== 1) throw new Error('Give exactly one of use, regain or set');
  const amount = change[keys[0]];
  if (!Number.isInteger(amount) || amount < 0 || amount > 99) throw new Error('The amount must be a whole number from 0 to 99');
  if (!Number.isFinite(current)) throw new Error(`${what} has no number on the sheet; nothing was changed`);
  if (keys[0] === 'use') {
    if (amount > current) throw new Error(`${what}: only ${current} left, cannot use ${amount}; nothing was changed`);
    return current - amount;
  }
  const next = keys[0] === 'set' ? amount : current + amount;
  if (Number.isFinite(max) && next > max) {
    if (keys[0] === 'set') throw new Error(`${what}: the most is ${max}; nothing was changed`);
    return max;
  }
  return next;
}

// The sheet writes for one resource change, as { field: value }, plus a line saying what happened.
// resource: "slot:<level>", "hit_dice", "temp_hp", "inspiration", "exhaustion",
// "death_save_successes", "death_save_failures", or a class resource's name (e.g. "Rage").
export function planResourceChange(snapshot, resource, change) {
  const id = String(resource ?? '').trim();
  const slot = id.match(/^slot:([1-9])$/i);
  if (slot) {
    const level = Number(slot[1]), s = snapshot.slots[level];
    if (!s) throw new Error(`No level ${level} spell slots on this sheet`);
    const left = applyChange(change, s.total - s.expended, s.total, `Level ${level} slots`);
    return { writes: { [`lvl${level}_slots_expended`]: s.total - left }, summary: `level ${level} slots ${left}/${s.total}` };
  }
  if (id === 'hit_dice') {
    const next = applyChange(change, snapshot.hitDice.current, snapshot.hitDice.max, 'Hit dice');
    return { writes: { hit_dice: next }, summary: `hit dice ${next}/${snapshot.hitDice.max}` };
  }
  if (id === 'temp_hp') {
    const next = applyChange(change, snapshot.tempHp, 999, 'Temporary HP');
    return { writes: { hp_temp: next }, summary: `temporary HP ${next}` };
  }
  if (id === 'inspiration') {
    const next = applyChange(change, snapshot.inspiration ? 1 : 0, 1, 'Heroic inspiration');
    return { writes: { inspiration: next }, summary: next ? 'has heroic inspiration' : 'no heroic inspiration' };
  }
  if (id === 'exhaustion') {
    const next = applyChange(change, snapshot.exhaustion, 6, 'Exhaustion');
    return { writes: { exhaustion: next }, summary: `exhaustion ${next}` };
  }
  const save = id.match(/^death_save_(successes|failures)$/);
  if (save) {
    const kind = save[1] === 'successes' ? 'succ' : 'fail', key = save[1];
    // regain marks a box, use clears one.
    const next = applyChange(change, snapshot.deathSaves[key], 3, `Death save ${key}`);
    return { writes: Object.fromEntries(SAVE_BOXES.map(n => [`deathsave_${kind}${n}`, n <= next ? 1 : 0])), summary: `death save ${key} ${next}/3` };
  }
  const matches = snapshot.resources.filter(r => r.name.toLowerCase() === id.toLowerCase());
  if (matches.length !== 1) {
    const names = snapshot.resources.map(r => r.name).join(', ') || 'none';
    throw new Error(matches.length ? `More than one resource is called "${id}"` : `No resource "${id}" on this sheet (class resources: ${names})`);
  }
  const r = matches[0], next = applyChange(change, r.current, r.max, r.name);
  return { writes: { [`repeating_resource_$${r.row}_current`]: next }, summary: `${r.name} ${next}/${r.max}` };
}

// The writes for a rest (2024 rules). Short: class resources that reset on a short rest come back;
// spending hit dice to heal is separate (update_sheet_resource, then update_token_hp with the roll).
// Long: also HP to max, temporary HP gone, every spell slot and hit die back, other class resources
// back, death saves cleared, exhaustion down by 1.
export function planRest(kind, snapshot, hp) {
  if (kind !== 'short' && kind !== 'long') throw new Error('A rest is "short" or "long"');
  const writes = {}, summary = [];
  for (const r of snapshot.resources) {
    const resets = r.reset === 'short' || (kind === 'long' && r.reset === 'long');
    if (resets && Number.isFinite(r.max) && r.current !== r.max) {
      writes[`repeating_resource_$${r.row}_current`] = r.max; summary.push(`${r.name} ${r.max}/${r.max}`);
    }
  }
  if (kind === 'long') {
    if (!Number.isFinite(hp?.max) || hp.max <= 0) throw new Error('The sheet has no maximum HP; no rest was applied');
    if (hp.current !== hp.max) { writes[hp.field] = hp.max; summary.push(`HP ${hp.max}/${hp.max}`); }
    if (snapshot.tempHp) { writes.hp_temp = 0; summary.push('temporary HP gone'); }
    for (const [level, s] of Object.entries(snapshot.slots)) {
      if (s.expended) { writes[`lvl${level}_slots_expended`] = 0; summary.push(`level ${level} slots ${s.total}/${s.total}`); }
    }
    if (Number.isFinite(snapshot.hitDice.max) && snapshot.hitDice.current !== snapshot.hitDice.max) {
      writes.hit_dice = snapshot.hitDice.max; summary.push(`hit dice ${snapshot.hitDice.max}/${snapshot.hitDice.max}`);
    }
    if (snapshot.deathSaves.successes || snapshot.deathSaves.failures) {
      for (const n of SAVE_BOXES) { writes[`deathsave_succ${n}`] = 0; writes[`deathsave_fail${n}`] = 0; }
      summary.push('death saves cleared');
    }
    if (snapshot.exhaustion > 0) { writes.exhaustion = snapshot.exhaustion - 1; summary.push(`exhaustion ${snapshot.exhaustion - 1}`); }
  }
  return { writes, summary: summary.length ? summary : ['nothing to restore'] };
}
