import { isActive } from './test-generation.mjs';

const column = (header, width, value) => ({ header, width, value });
const optionLetter = (index) => index < 26 ? String.fromCharCode(65 + index) : String(index + 1);

// The column letters are positional. Authored option IDs can be nonsequential
// or arbitrary strings, so resolve the key against the actual list first.
function correctAnswer(q) {
  const ids = new Set((q.correct_option_ids || []).map(String));
  return (q.options || []).flatMap((o, i) => ids.has(String(o.id)) ? [optionLetter(i)] : []).join(', ');
}

function answerColumns(questions) {
  const count = questions.reduce((n, q) => Math.max(n, q.options?.length || 0), 0);
  return [
    ...Array.from({ length: count }, (_, i) => column(`Option ${optionLetter(i)}`, 48, (q) => q.options?.[i]?.label)),
    column('Correct answer', 20, correctAnswer),
    column('Rubric', 58, (q) => q.rubric),
  ];
}

export function exportModuleBank(bank, questions) {
  const modules = new Map(bank.modules.map((m) => [m.key, m.name]));
  const rows = [...questions, ...(bank.optional?.questions || [])];
  return workbook(`ecod-${bank.roleKey}-questions.xlsx`, rows, [
    column('Module', 13, (q) => q.module),
    column('Family', 34, (q) => q.family),
    column('Pool', 14, (q) => q.optional ? 'Optional' : 'Primary'),
    ...answerColumns(rows),
    column('Rationale', 50, (q) => q.rationale),
    column('Probes', 55, (q) => q.probes?.join('\n')),
    column('Difficulty', 15, (q) => q.difficulty),
    column('Band', 20, (q) => q.band),
    column('Minutes', 14, (q) => q.minutes),
    column('Mode', 24, (q) => q.mode),
    column('Help text', 48, (q) => q.help_text),
    column('Tags', 34, (q) => q.tags?.join(', ')),
    column('Gap tag', 36, (q) => q.gap_tag),
    column('Red flags', 48, (q) => q.red_flags),
    column('Enrichment', 54, (q) => q.enrichment),
    column('Module name', 40, (q) => modules.get(q.module)),
    column('Source', 24, (q) => q.optional ? 'Legacy catalogue' : q.authored ? 'Admin' : 'Published'),
    column('Track', 36, () => bank.role_name),
  ]);
}

export function exportCatalogue(questions, roles, competencies, role) {
  const names = new Map(roles.map((r) => [r.id, r.name]));
  const key = (role?.key || 'all-roles').replace(/[^a-z0-9_-]/gi, '-');
  return workbook(`ecod-${key}-catalogue.xlsx`, questions, [
    column('Role', 36, (q) => names.get(q.role_id)),
    column('Competency', 34, (q) => competencies[q.competency_id]),
    ...answerColumns(questions),
    column('Difficulty', 18, (q) => q.difficulty),
    column('Points', 13, (q) => q.points),
    column('Help text', 48, (q) => q.help_text),
    column('Audio required', 20, (q) => q.audio_required ? 'Yes' : 'No'),
  ]);
}

async function workbook(filename, questions, fields) {
  // Load the Excel writer only for exports, keeping it off the exam path.
  const { default: writeExcelFile } = await import('write-excel-file/node');
  const columns = [
    column('Question ID', 23, (q) => q.id),
    column('Prompt', 75, (q) => q.prompt),
    // The optional bank groups legacy self-rating scales with objectives.
    column('Type', 18, (q) => q.optional && q.type === 'objective' && !q.options?.length ? 'scale' : q.type),
    column('Status', 15, (q) => q.removed ? 'Removed' : isActive(q) ? 'Active' : 'Inactive'),
    ...fields,
  ].map(({ header, width, value }) => ({
    width,
    header: { value: header, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: '#203A51', height: 24, alignVertical: 'center' },
    cell: (q, index) => {
      const v = value(q) ?? '';
      // Even a prompt beginning with "=" must be a literal Excel string.
      return {
        value: v, type: typeof v === 'number' ? Number : String,
        wrap: true, alignVertical: 'center', backgroundColor: index % 2 ? '#F1F6FA' : '#FFFFFF',
      };
    },
  }));
  const file = await writeExcelFile(questions, {
    sheet: 'Questions', columns, stickyRowsCount: 1, stickyColumnsCount: 1, autoFilter: true,
  }, { fontSize: 10 }).toBuffer();
  return {
    filename, total: questions.length,
    content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    file_base64: file.toString('base64'),
  };
}
