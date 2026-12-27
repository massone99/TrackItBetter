import { suggestReplacements, type Candidate } from '../suggest';

const item = (id: string, name: string, more: Partial<Candidate> = {}): Candidate => ({ id, name, metric: 'reps', category: 'push', movementGroup: 'vertical-push', level: null, ...more });
const pike = item('pike', 'Pike Push-up');
const library = [
  pike, item('twin', 'Pike push-up'), item('dip', 'Bench Dip'), item('easy', 'Pike Push-up on a Box', { level: 1 }), item('elevated', 'Elevated Pike Push-up', { level: 2 }), item('wall', 'Wall Handstand Push-up', { level: 4 }),
  item('mine', 'V Push-up', { movementGroup: null }), item('flat', 'Push-up', { movementGroup: 'horizontal-push' }), item('hold', 'Pike Hold', { metric: 'time' }), item('row', 'Pike Row', { category: 'pull' }),
];
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe('suggestReplacements', () => {
  it('puts the next steps first, then exercises alike', () => {
    const tree = { progressions: [{ id: 'wall', depth: 1, parents: [] }], regressions: [{ id: 'easy', depth: 1, parents: [] }], variations: ['gone'], prerequisites: [], unlocks: [] };
    expect(suggestReplacements(pike, library, tree as never)).toEqual([
      { id: 'wall', relation: 'harder' }, { id: 'easy', relation: 'easier' }, { id: 'elevated', relation: 'group' }, { id: 'mine', relation: 'group' }, { id: 'dip', relation: 'group' },
    ]);
  });
  it('without progressions goes by name, group and measure', () => {
    expect(ids(suggestReplacements(pike, library, null))).toEqual(['easy', 'elevated', 'mine', 'wall', 'dip']);
    expect(ids(suggestReplacements({ ...pike, level: 2 }, library, null)).slice(0, 2)).toEqual(['elevated', 'easy']);
  });
  it('leaves out what the workouts have already, and works for an exercise with no movement group', () => {
    expect(ids(suggestReplacements(pike, library, null, new Set(['elevated'])))).not.toContain('elevated');
    expect(ids(suggestReplacements(library.find(({ id }) => id === 'mine')!, library, null))).toEqual(expect.arrayContaining(['pike', 'flat']));
  });
});
