import { suggestionsChoice, suggestionsForWorkout, suggestionsOn, tempoByProgram } from '../suggestions';
import { programSessionWorkoutName, type UserProgram } from '../userProgram';

const program = (suggestions?: boolean, own?: boolean | null): UserProgram => ({ id: 'p', name: 'Plan', updatedAt: '2027-01-01', suggestions, sessions: [{ id: 'a', name: 'A', exercises: [], suggestions: own }, { id: 'b', name: 'B', exercises: [] }] });

it('takes the choice of the workout, else of the program, else shows them', () => {
  expect(suggestionsOn(null)).toBe(true);
  expect(suggestionsOn({ suggestions: false }, {})).toBe(false);
  expect(suggestionsOn({ suggestions: false }, { suggestions: true })).toBe(true);
  expect(suggestionsOn({}, { suggestions: false })).toBe(false);
});

it('keeps following the program when the choice is the same', () => {
  expect(suggestionsChoice({}, true)).toBeNull();
  expect(suggestionsChoice({}, false)).toBe(false);
  expect(suggestionsChoice({ suggestions: false }, false)).toBeNull();
  expect(suggestionsChoice({ suggestions: false }, true)).toBe(true);
});

it('finds the choice for the workout being done', () => {
  const off = program(false, true);
  expect(suggestionsForWorkout([off], programSessionWorkoutName(off, off.sessions[0]))).toBe(true);
  expect(suggestionsForWorkout([off], programSessionWorkoutName(off, off.sessions[1]))).toBe(false);
  expect(suggestionsForWorkout([off], 'Something else')).toBe(true);
});

it('knows which exercises get their tempo from the weekly progression', () => {
  const exercises = [{ id: 'a', exerciseId: 'dip', sets: 1, target: 5, tempo: '30X0' }, { id: 'b', exerciseId: 'row', sets: 1, target: 5 }];
  const plan = (tempoSec: number) => [{ id: 'p', name: 'P', updatedAt: '', sessions: [{ id: 's', name: 'Day', exercises }], cycle: { steps: { tempoSec } } }] as unknown as UserProgram[];
  expect(tempoByProgram(plan(1), 'P · Day')).toEqual(['dip']);
  expect(tempoByProgram(plan(0), 'P · Day')).toEqual([]);
  expect(tempoByProgram(plan(1), 'Other')).toEqual([]);
});
