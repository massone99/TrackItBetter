import schema from '../../../../docs/trackitbetter-import.schema.json';
import catalog from '../../../db/seed/exercises.json';
import { exampleText, extractJson, importExample, importGuide } from '../importFormat';
import { ImportError, planImport, toProgram } from '../importJson';
import { guidedPrograms } from '../../programs/guided';
import { programMethods } from '../../programs/methods';

jest.mock('../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn(async () => undefined) }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));

const known = (Array.isArray(catalog) ? catalog : (catalog as { exercises: unknown[] }).exercises) as { id: string; name: string; metric: string }[];
const plan = (text: string) => planImport(text, known as never);
const file = (program: object) => JSON.stringify({ format: 'trackitbetter-import', version: 1, programs: [{ name: 'P', sessions: [{ name: 'A', exercises: [{ exercise: 'pull-up' }] }], ...program }] });

/** Property names used by `value` that `node` of the schema does not describe. */
function unknownKeys(value: unknown, node: Record<string, unknown> | undefined, path = ''): string[] {
  const defs = schema.$defs as unknown as Record<string, Record<string, unknown>>;
  const resolved = node?.$ref ? defs[String(node.$ref).split('/').pop()!] : node;
  if (!resolved) return [];
  if (Array.isArray(resolved.oneOf) && value && typeof value === 'object') {
    const options = (resolved.oneOf as Record<string, unknown>[]).map((option) => unknownKeys(value, option, path));
    return options.sort((a, b) => a.length - b.length)[0];
  }
  if (Array.isArray(value)) return value.flatMap((item, index) => unknownKeys(item, resolved.items as Record<string, unknown>, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  const properties = resolved.properties as Record<string, Record<string, unknown>> | undefined;
  if (!properties) return [`${path}?`];
  return Object.entries(value).flatMap(([key, child]) => (key in properties ? unknownKeys(child, properties[key], `${path}.${key}`) : [`${path}.${key}`]));
}

describe('the import format given to the user', () => {
  it('has an example the app imports as described', () => {
    const { file: parsed } = plan(exampleText());
    const program = toProgram(parsed.programs[0], (reference) => reference);
    expect(program.cycle).toMatchObject({ perWeek: 4, anchor: null, steps: { reps: 1 } });
    expect(program.cycle!.weeks.map((week) => week.kind)).toEqual(['train', 'train', 'train', 'train', 'easy', 'test']);
    expect(program.sessions[0].exercises[0].block).toBe('warmup');
    expect(program.sessions[0].exercises[1].fromMax).toEqual({ kind: 'short', by: 3 });
  });

  it('carries the example and, when asked, the exercises of the library', () => {
    expect(plan(extractJson(importGuide())).file.programs).toHaveLength(1);
    expect(importGuide([{ id: 'x-1', name: 'My lift', metric: 'reps' }])).toContain('- x-1: My lift (reps)');
    expect(importGuide()).not.toContain('Exercises already in the app');
  });

  it('describes every field used by the example, the ready-made and the generated programs in the schema', () => {
    const root = schema as unknown as Record<string, unknown>;
    const generated = programMethods.flatMap((method) => (['en', 'it'] as const).map((lang) => method.file(method.parse(null), lang, (id) => known.find((exercise) => exercise.id === id)?.metric)));
    for (const input of [importExample, ...guidedPrograms.map((program) => program.file('en')), ...generated]) expect(unknownKeys(input, root)).toEqual([]);
  });

  it('finds the JSON inside an assistant’s answer', () => {
    expect(extractJson('Here it is:\n```json\n{"a":1}\n```\nEnjoy!')).toBe('{"a":1}');
    expect(extractJson('Sure! {"a":{"b":2}} Done.')).toBe('{"a":{"b":2}}');
    expect(extractJson('nothing here')).toBe('nothing here');
  });
});

describe('importing groups and progressions', () => {
  it('puts workouts in their group and refuses an unknown one', () => {
    const groups = [{ name: 'Week 1' }, { name: 'Week 2' }];
    const session = (group: string) => ({ sessions: [{ name: 'A', group, exercises: [{ exercise: 'pull-up' }] }], groups });
    const program = toProgram(plan(file(session('week 2'))).file.programs[0], (reference) => reference);
    expect(program.layout).toBe('weeks');
    expect(program.groups!.find((group) => group.id === program.sessions[0].groupId)!.name).toBe('Week 2');
    expect(() => plan(file(session('Week 9')))).toThrow(ImportError);
  });

  it('refuses sizes and weeks that make no sense', () => {
    const exercise = (more: object) => file({ sessions: [{ name: 'A', exercises: [{ exercise: 'pull-up', ...more }] }] });
    for (const bad of [{ fromMax: { short: 40 } }, { fromMax: { percent: 0 } }, { fromMax: 'half' }, { block: 'finisher' }, { everySec: 2 }]) expect(() => plan(exercise(bad))).toThrow(ImportError);
    expect(() => plan(file({ cycle: { weeks: [] } }))).toThrow(ImportError);
    expect(() => plan(file({ cycle: { weeks: [{ repeat: 16 }, {}] } }))).toThrow(ImportError);
  });
});
