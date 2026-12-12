import { rmIntensityPct, setRmTable } from '../rmTable';
import { estimateOneRepMax } from '../e1rm';
import { estimateStrength } from '../strengthEstimates';
import { evaluateSetDualInol } from '../inol';

afterEach(() => setRmTable('A'));

it('matches both Slide 114 rows and interpolates fractional reps', () => {
  const values = [55, 60, 65, 70, 75, 80, 85, 90, 95];
  expect([18, 16, 14, 12, 10, 8, 6, 4, 3].map(n => rmIntensityPct(n, 'A'))).toEqual(values);
  expect([18, 16, 14, 10, 8, 6, 5, 3, 1].map(n => rmIntensityPct(n, 'B'))).toEqual(values);
  expect(rmIntensityPct(11.5, 'B')).toBe(68.125);
  expect(rmIntensityPct(36)).toBe(40);
});

it('switches estimates, calculator loads and INOL together', () => {
  setRmTable('B');
  expect(estimateOneRepMax(75, 8)).toBe(100);
  const result = estimateStrength({ mode: 'reps', amount: 8, rpe: 10, bodyShare: 1, bodyweightKg: 70, addedLoadKg: 5, assistKg: 0 });
  expect(result.vsBodyKg).toBe(25);
  expect(result.table[0].loadKg).toBe(95);
  expect(result.table[3].loadKg).toBe(75);
  for (const addedLoadKg of [0, 60]) {
    const input = { reps: 6, rpe: 8, addedLoadKg, daily1RmKg: 80, global1RmKg: 100 };
    expect(evaluateSetDualInol(input).daily.intensityPct).toBe(75);
  }
  setRmTable('A');
  expect(estimateOneRepMax(75, 8)).toBe(93.75);
});
