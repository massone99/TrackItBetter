/**
 * Execution tempo: the seconds of each part of a rep, always in this order whatever the exercise starts with:
 * lowering, pause at the bottom, lifting, pause at the top. Written "30X0"; X lifts as fast as possible.
 * Only for reps: a hold has a duration and a distance a pace.
 */
export type TempoPhase = 'down' | 'bottom' | 'up' | 'top';
export const TEMPO_PHASES: readonly TempoPhase[] = ['down', 'bottom', 'up', 'top'];

/** Seconds per part; `up` 0 is X. */
export type Tempo = Record<TempoPhase, number>;

export const TEMPO_MAX_SEC = 20;
/** A normal rep: what a rep without a tempo counts as when a progression starts from it. */
export const NORMAL_TEMPO: Tempo = { down: 1, bottom: 0, up: 0, top: 0 };

export const TEMPO_PRESETS = [
  { id: 'negative', tempo: '30X0' },
  { id: 'pause', tempo: '22X0' },
  { id: 'controlled', tempo: '2020' },
  { id: 'squeeze', tempo: '20X2' },
] as const;

/** Reads "30X0", "3-0-X-0", "3/0/x/0" or "10-0-X-0"; null when it is not a tempo. */
export function parseTempo(value: unknown): Tempo | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().toUpperCase();
  const parts = /^[\dX]{4}$/.test(text) ? [...text] : text.split(/\s*[-/:.,]\s*|\s+/);
  if (parts.length !== 4 || !parts.every((part, index) => /^\d{1,2}$/.test(part) || (part === 'X' && index === 2))) return null;
  const [down, bottom, up, top] = parts.map((part) => (part === 'X' ? 0 : Number(part)));
  const tempo = { down, bottom, up, top };
  return TEMPO_PHASES.every((phase) => tempo[phase] <= TEMPO_MAX_SEC) ? tempo : null;
}

/** "30X0"; with a part of 10 s or more "10-0-X-0", so the digits stay readable. */
export function formatTempo(tempo: Tempo): string {
  const parts = TEMPO_PHASES.map((phase) => (phase === 'up' && tempo.up === 0 ? 'X' : String(tempo[phase])));
  return parts.join(parts.some((part) => part.length > 1) ? '-' : '');
}

/** The one way a tempo is written, or null: used on everything read from storage, a file or a form. */
export function cleanTempo(value: unknown): string | null {
  const tempo = parseTempo(value);
  return tempo && formatTempo(tempo);
}

/** How long a part takes: an explosive lift counts as a second. */
export const phaseSeconds = (tempo: Tempo, phase: TempoPhase): number => (phase === 'up' ? Math.max(1, tempo.up) : tempo[phase]);

/** Seconds one rep takes; null without a tempo. */
export function repSeconds(value: string | null | undefined): number | null {
  const tempo = parseTempo(value);
  return tempo && TEMPO_PHASES.reduce((sum, phase) => sum + phaseSeconds(tempo, phase), 0);
}

export const slowerBy = (tempo: Tempo, phase: TempoPhase, seconds: number, max = TEMPO_MAX_SEC): Tempo =>
  ({ ...tempo, [phase]: Math.max(tempo[phase], Math.min(max, phaseSeconds(tempo, phase) + seconds)) });

/** The tempo all these sets share, or null when they have none or differ. */
export function sharedTempo(sets: readonly { tempo?: string | null }[]): string | null {
  const first = sets[0]?.tempo ?? null;
  return first !== null && sets.every((set) => set.tempo === first) ? first : null;
}

export interface TempoRule { phase: TempoPhase; stepSec: number; maxSec: number }
export type TempoStep =
  | { kind: 'slow_tempo'; nextTempo: string }
  | { kind: 'tempo_at_cap'; tempo: string; maxSec: number };

/** The next tempo after last time's sets: the chosen part a step slower than the fastest of them, up to the limit. Sets without a tempo say nothing. */
export function nextTempo(last: readonly (string | null | undefined)[], rule: TempoRule): TempoStep {
  const tempos = last.map(parseTempo).filter((tempo): tempo is Tempo => tempo !== null);
  const from = tempos.length > 0 ? tempos.reduce((least, tempo) => (tempo[rule.phase] < least[rule.phase] ? tempo : least)) : NORMAL_TEMPO;
  if (from[rule.phase] >= rule.maxSec) return { kind: 'tempo_at_cap', tempo: formatTempo(from), maxSec: rule.maxSec };
  return { kind: 'slow_tempo', nextTempo: formatTempo(slowerBy(from, rule.phase, rule.stepSec, rule.maxSec)) };
}

/** Every tempo a rule goes through from a normal rep: "20X0 → 30X0 → …", to show before it is chosen. */
export function tempoLadder(rule: TempoRule): string[] {
  const steps: string[] = [];
  for (let step = nextTempo([], rule); step.kind === 'slow_tempo'; step = nextTempo([step.nextTempo], rule)) steps.push(step.nextTempo);
  return steps;
}
