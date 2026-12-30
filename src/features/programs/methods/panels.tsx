import type { ComponentType } from 'react';
import type { EstablishedMax } from '../../../domain/maxSizing';
import type { MaxEntry } from './MaxList';
import { KBOGES_STEPS, KBogesPanel, KBogesSummary } from './KBogesPanel';
import type { Lang } from './types';

/** What the settings of a method get from the page around them. */
export interface PanelProps<Settings> {
  settings: Settings;
  onChange: (settings: Settings) => void;
  lang: Lang;
  /** Name and measure of an exercise of the library. */
  library: ReadonlyMap<string, { name: string; metric: string }>;
  maxes: ReadonlyMap<string, EstablishedMax>;
  /** A max entered by hand; null removes it. */
  onMax: (reference: string, next: MaxEntry | null) => void;
  /** Which of the method's steps to show; nothing for any other, so what was open is still there on coming back. */
  step: string;
  /** A workout of the program was already done. */
  started: boolean;
}

export interface SummaryProps<Settings> extends Pick<PanelProps<Settings>, 'settings' | 'library' | 'maxes' | 'started'> {
  onOpen: (step: number) => void;
}

export interface MethodSteps {
  /** The wizard's steps before the preview, in order; their names are in `generator.steps`. */
  steps: readonly string[];
  /** The steps that change how long the program and its workouts are: the length is shown there. */
  sizing: readonly string[];
  Panel: ComponentType<PanelProps<any>>;
  /** What was chosen in each step, beside the preview. */
  Summary: ComponentType<SummaryProps<any>>;
}

/** The settings of each method, by its id. */
export const methodPanels: Record<string, MethodSteps> = { 'kboges-block': { steps: KBOGES_STEPS, sizing: ['schedule', 'exercises'], Panel: KBogesPanel, Summary: KBogesSummary } };
