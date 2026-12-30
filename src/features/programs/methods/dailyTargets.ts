import type { TFunction } from 'i18next';
import type { ComponentProps, ComponentType } from 'react';
import { DailyRepsSheet } from './DailyRepsSheet';
import { dailySummary } from './KBogesDailyReps';

type SheetProps = ComponentProps<typeof DailyRepsSheet>;

/** Methods with daily rep targets, by id: a sheet to set them on a program already going, and what they are now in a line. */
export const dailyTargets: Partial<Record<string, {
  Sheet: ComponentType<SheetProps>;
  summary: (settings: any, library: SheetProps['library'], maxes: SheetProps['maxes'], t: TFunction) => string | null;
}>> = { 'kboges-block': { Sheet: DailyRepsSheet, summary: dailySummary } };
