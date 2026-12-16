import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers/world.mjs';
import { moduleBankFor } from '../src/content/module-banks.mjs';
import { parseSheet } from '../src/core/sheet-parser.mjs';

async function download(w, path, query) {
  const { status, body } = await w.call('GET', path, { token: w.tok, query });
  assert.equal(status, 200, body.error);
  assert.match(body.filename, /\.xlsx$/);
  assert.equal(body.content_type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const { rows } = parseSheet(Buffer.from(body.file_base64, 'base64'));
  assert.equal(rows.length, body.total);
  return rows;
}

const path = '/admin/question-bank/export';

test('RSA exports every primary and optional question once, with answers and rubrics', async (t) => {
  const w = await makeWorld({ t });
  const rows = await download(w, path, { role_key: 'databricks-rsa' });
  const bank = moduleBankFor('databricks-rsa');
  const byId = new Map(rows.map((r) => [r.question_id, r]));
  assert.equal(rows.length, 348 + 115);
  assert.equal(byId.size, rows.length);
  assert.equal(rows.filter((r) => r.type === 'scale').length, 15);
  for (const q of [...bank.questions, ...bank.optional.questions]) {
    const row = byId.get(q.id);
    assert.equal(row.pool, q.optional ? 'Optional' : 'Primary');
    assert.equal(row.module, q.module);
    assert.equal(row.prompt, q.prompt);
    assert.equal(row.rubric, q.rubric || '');
    assert.equal(row.probes, (q.probes || []).join('\n'));
    const answers = row.correct_answer ? row.correct_answer.split(', ') : [];
    assert.deepEqual(answers.map((letter) => row['option_' + letter.toLowerCase()]).sort(),
      (q.correct_option_ids || []).map((id) => q.options.find((o) => o.id === id).label).sort());
  }
});

test('module export respects track, published removals and authored rows with custom option IDs', async (t) => {
  const w = await makeWorld({ t });
  const role_key = 'technology-risk-sama';
  const bank = moduleBankFor(role_key);
  const first = bank.questions[0];
  await w.store.insert('bank_question_overrides', { role_key, question_id: first.id, active: false });
  const custom = {
    role_key, module: first.module, family: first.family, family_id: first.family_id,
    type: 'objective', prompt: '=1+2 & <sample> — हिन्दी', active: false,
    options: Array.from('acdefghi', (id) => ({ id, label: 'Choice ' + id })), correct_option_ids: ['i'],
  };
  await w.store.insert('bank_questions', custom);
  await w.store.insert('bank_questions', { ...custom, role_key: 'databricks-rsa', prompt: 'Other track' });
  const rows = await download(w, path, { role_key });
  assert.equal(rows.length, bank.questions.length + 1);
  assert.ok(rows.every((r) => r.track === bank.role_name && r.pool === 'Primary'));
  assert.equal(rows.find((r) => r.question_id === first.id).status, 'Removed');
  const added = rows.find((r) => r.source === 'Admin');
  assert.equal(added.status, 'Inactive');
  assert.equal(added.prompt, custom.prompt);
  assert.equal(added.option_h, 'Choice i');
  assert.equal(added.correct_answer, 'H');
  assert.equal((await w.call('GET', path, { token: w.tok, query: { role_key: 'unknown' } })).status, 400);
});

test('catalogue Excel export applies the role filter before pagination and requires admin access', async (t) => {
  const w = await makeWorld({ t });
  const other = await w.store.insert('roles', { name: 'Other', key: 'other' });
  await w.store.insert('questions', { role_id: other.id, prompt: 'Another role', type: 'scale' });
  const query = { format: 'xlsx', role_id: w.role.id, limit: 1, offset: 1 };
  const rows = await download(w, '/admin/questions', query);
  assert.equal(rows.length, w.questions.length);
  assert.ok(rows.every((r) => r.role === w.role.name && r.competency));
  assert.equal((await download(w, '/admin/questions', { format: 'xlsx' })).length, rows.length + 1);
  const { token } = await w.assessorUser('other.assessor');
  for (const route of [path, '/admin/questions']) {
    assert.equal((await w.call('GET', route, { token, query })).status, 403);
  }
});
