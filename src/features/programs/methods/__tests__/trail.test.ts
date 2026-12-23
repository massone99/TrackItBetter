import { trailAfter } from '../trail';

/** Moves through steps from the first one; a string is a step opened from the summary. */
const walk = (start: number, ...moves: (number | string)[]) => {
  let at = start;
  let trail: number[] = [];
  for (const move of moves) { trail = trailAfter(trail, at, Number(move), typeof move === 'string'); at = Number(move); }
  return trail;
};

it('goes back through the steps seen, and never forward', () => {
  expect(walk(0, 1, 2)).toEqual([0, 1]);
  expect(walk(0, 1, 2, 1)).toEqual([0]);
  expect(walk(0, 1, 2, 1, 2, 1, 2)).toEqual([0, 1]);
  expect(walk(0, 4, 3)).toEqual([0]);
  expect(walk(4, 3)).toEqual([]);
});

it('comes back to the summary from a step opened there', () => {
  expect(walk(0, 4, '2')).toEqual([0, 4]);
  expect(walk(0, 4, '2', 3, 4)).toEqual([0]);
  expect(walk(4, '1')).toEqual([4]);
});
