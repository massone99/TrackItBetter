import type { ComponentType } from 'react';
import type { EstablishedMax } from '../../../domain/maxSizing';
import type { MaxChanges } from './CalibrateSheet';
import { KBogesPanel } from './KBogesPanel';
import type { Lang } from './types';

/** What the settings of a method get from the page around them. */
export interface PanelProps<Settings> {
  settings: Settings;
  onChange: (settings: Settings) => void;
  lang: Lang;
  /** Name and measure of an exercise of the library. */
  library: ReadonlyMap<string, { name: string; metric: string }>;
  maxes: ReadonlyMap<string, EstablishedMax>;
  /** Saves maxes entered by hand; null removes one. */
  onMaxes: (changes: MaxChanges) => void;
  /** A workout of the program was already done. */
  started: boolean;
}

/** The settings of each method, by its id. */
export const methodPanels: Record<string, ComponentType<PanelProps<any>>> = { 'kboges-block': KBogesPanel };
