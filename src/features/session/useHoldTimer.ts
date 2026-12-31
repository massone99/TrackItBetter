import { useCallback, useEffect, useRef, useState } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { holdCue, holdPhase, recordedSeconds, startHold, type HoldMode, type HoldPhase, type HoldTimer } from '../../domain/holdTimer';
import { playBeep } from '../../shared/audio/beeps';
import { readPreference, writePreference } from '../../shared/settings/preferences';

const MODE_KEY = 'workout.holdMode';
const KEEP_AWAKE_TAG = 'hold-timer';

/** The hold mode used for a set nobody picked one for: the last one chosen on this device. */
export function defaultHoldMode(): HoldMode {
  return readPreference(MODE_KEY) === 'target' ? 'target' : 'free';
}

export function rememberHoldMode(mode: HoldMode): void {
  writePreference(MODE_KEY, mode);
}

export interface ActiveHold {
  setId: string;
  phase: HoldPhase;
  mode: HoldMode;
  targetSec: number;
}

/**
 * Runs one hold at a time: countdown with beeps, then the hold. A target hold that reaches its time
 * calls `onFinished` by itself; `stop` returns the seconds to record for a hold stopped by hand.
 */
export function useHoldTimer(onFinished: (setId: string, seconds: number) => void) {
  const [running, setRunning] = useState<{ setId: string; timer: HoldTimer } | null>(null);
  const runningRef = useRef<typeof running>(null);
  const [phase, setPhase] = useState<HoldPhase | null>(null);
  const previous = useRef<HoldPhase | null>(null);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; });

  // Nobody touches the phone during a hold: the screen stays on from the countdown to the end.
  const active = running !== null;
  useEffect(() => {
    if (!active) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => { void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined); };
  }, [active]);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (runningRef.current !== running) return;
      const current = holdPhase(running.timer, Date.now());
      const cue = holdCue(previous.current, current);
      previous.current = current;
      if (cue) playBeep(cue);
      setPhase(current);
      if (current.phase === 'done') {
        runningRef.current = null;
        setRunning(null);
        finished.current(running.setId, current.elapsed);
      }
    };
    tick();
    const interval = setInterval(tick, 200);
    return () => clearInterval(interval);
  }, [running]);

  const start = useCallback((setId: string, mode: HoldMode, targetSec: number) => {
    if (runningRef.current) return;
    previous.current = null;
    const next = { setId, timer: startHold(Date.now(), mode, targetSec) };
    runningRef.current = next;
    setRunning(next);
  }, []);

  /** Stops the hold and returns the seconds held (0 while still counting down). */
  const stop = useCallback((): number => {
    const current = runningRef.current;
    const seconds = current ? recordedSeconds(holdPhase(current.timer, Date.now())) : 0;
    runningRef.current = null;
    setRunning(null);
    setPhase(null);
    return seconds;
  }, []);

  const shown: ActiveHold | null = running && phase && phase.phase !== 'done'
    ? { setId: running.setId, phase, mode: running.timer.mode, targetSec: running.timer.targetSec }
    : null;
  return { active: shown, start, stop };
}
