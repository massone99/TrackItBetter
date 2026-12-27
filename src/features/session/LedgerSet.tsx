import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Icon, Text, tapFeedback, type IconName } from '../../shared/components/ui';
import { ChipsFold } from './ChipsFold';
import { useInk } from '../../shared/theme/ink';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';

/** Band swatches and the assistance ("15" kg, shown as "−15"); `assist` is null while unknown. */
export interface LedgerBands { colors: string[]; assist: string | null }

export interface LedgerCommon {
  /** "W" for a warm-up, else the working number. */
  label: string;
  /** "L" / "R" for a pair side, "L/R" for a whole pair on one row. */
  side?: 'L' | 'R' | 'L/R' | null;
  warmup?: boolean;
}

export interface LedgerHeaderProps {
  /** REPS / SEC / M (use `t('ledger.repsCol')` etc.). */
  valueLabel: string;
  live?: boolean;
  /** Hide the KG column when the exercise has no load. */
  withLoad?: boolean;
}

export interface LedgerRowProps extends LedgerCommon {
  value: string;
  live?: boolean;
  note?: string | null;
  clips?: number;
  active?: boolean;
  record?: boolean;
  onRecordPress?: () => void;
  /** Only when the sets have different ones; one for all reads in the exercise's header. */
  tempo?: string | null;
  progression?: string | null;
  units?: string;
  rpe?: string | null;
  /** The set counts as hard: its RPE is in colour. */
  hard?: boolean;
  /** Load in kg, already formatted; null hides it. */
  load?: string | null;
  bands?: LedgerBands | null;
  withLoad?: boolean;
  onOpen: () => void;
  onMenu: () => void;
  /** The next set to fill while another one is open: blue tint, rail, number tag and a NEXT mark. */
  next?: boolean;
}

export interface LedgerChip { onPress: () => void; open?: boolean }

export interface LedgerActiveRowProps extends LedgerCommon {
  withLoad: boolean;
  /** Folds the set in hand to a one-line row (its number becomes the button; a tap on empty space does it too). */
  onFold?: () => void;
  /** Held press on the row: the set menu, as its three dots. */
  onMenu?: () => void;
  valueField: ReactNode;
  valueDown?: ReactNode;
  valueUp?: ReactNode;
  loadField?: ReactNode;
  loadDown?: ReactNode;
  loadUp?: ReactNode;
  onComplete: () => void;
  /** Replaces the complete button (timed sets pass their hold button). */
  completeSlot?: ReactNode;
  rpe?: (LedgerChip & { value: string | null; target?: string | null }) | null;
  form?: (LedgerChip & { value: string | null }) | null;
  rom?: (LedgerChip & { value: string | null }) | null;
  bands?: (LedgerChip & LedgerBands) | null;
  rest?: (LedgerChip & { value: string; filled?: boolean }) | null;
  note?: (LedgerChip & { text: string | null }) | null;
  video?: (LedgerChip & { clips: number }) | null;
  /** The open RPE / form / ROM picker. */
  panel?: ReactNode;
  /** A done set opened to edit (green) or the set to fill now (blue). */
  tone?: 'next' | 'edit';
  /** The exercise uses bands: the band line shows on the set in hand even when it has none yet. */
  bandsInUse?: boolean;
  live?: {
    fieldLabel: string;
    unit?: string;
    comparable: string | null;
    /** How far the value in hand is from last time: "+1", "−2"; null when equal. */
    delta?: { text: string; up: boolean } | null;
    /** Logs the left and the right side together, with the value in hand. */
    both?: { label: string; onPress: () => void };
    bandsText?: string;
    action: string;
    done: boolean;
    /** One-tap RPE of a finished set opened again. */
    rating?: ReactNode;
    holding?: boolean;
    disabled?: boolean;
    onAction: () => void;
    onManual?: () => void;
    /** "Set 2 of 4 · Left side", above the value. */
    badge?: string;
    /** Rest after this set, and the set's clips: chips of the editor. */
    rest?: { value: string; filled: boolean; onPress: () => void };
    video?: { clips: number; onPress: () => void };
    /** How each rep is done, on exercises that use a tempo. */
    tempo?: { value: string; filled: boolean; onPress: () => void };
    /** Off when the screen's footer carries the action (the set to do in one-at-a-time mode). */
    inlineAction?: boolean;
    /** Timed/hold set controls: active mode toggle, live countdown readout, and 1-tap manual log without timer. */
    hold?: {
      mode: 'free' | 'target';
      onToggleMode: () => void;
      phaseLabel: string | null;
      liveValue: string | null;
      manualLabel: string | null;
      onManual: () => void;
    };
  };
}

function setText(label: string, side: 'L' | 'R' | 'L/R' | null | undefined) {
  return side ? `${label}${side}` : label;
}

function useSetName({ label, side, warmup }: LedgerCommon) {
  const { t } = useTranslation();
  return warmup ? `${t('ledger.warmup')} ${side ?? ''}`.trim() : t('ledger.set', { label: setText(label, side) });
}

/** Column header of a ledger: SET | value | KG | DONE. */
export function LedgerHeader({ valueLabel, withLoad = true, live = false }: LedgerHeaderProps) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const marks = useMarksLayout();
  const ink = useInk();
  const cell = [styles.headText, { color: palette.textMuted }];
  return (
    <View style={[styles.header, { borderBottomColor: ink }, live && [styles.liveHeader, { backgroundColor: palette.surfaceMuted }]]} accessibilityRole="header">
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[live ? styles.liveRowNumber : styles.colSet, ...cell]}>{live ? t('liveWorkout.setColumn') : t('ledger.setCol')}</Text>
      <Text style={[styles.colField, ...cell]}>{valueLabel}</Text>
      {withLoad ? <Text style={[styles.colField, ...cell]}>{t(live ? 'liveWorkout.loadColumn' : 'ledger.kgCol')}</Text> : null}
      {live && !marks.below ? <View style={[styles.marks, { width: marks.width }]} /> : null}
      {live ? <View style={styles.colDone} /> : <Text style={[styles.colDone, ...cell]}>{t('ledger.doneCol')}</Text>}
    </View>
  );
}

function Swatches({ colors }: { colors: string[] }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <>
      {colors.map((color, index) => <View key={`${color}-${index}`} style={[styles.swatch, { backgroundColor: color, borderColor: palette.border }]} />)}
    </>
  );
}

function LoadCell({ load, bands, muted }: { load?: string | null; bands?: LedgerBands | null; muted: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const color = muted ? palette.textMuted : palette.text;
  if (bands && bands.colors.length > 0) {
    return (
      <View style={[styles.colField, styles.bandsCell]}>
        <Swatches colors={bands.colors} />
        {bands.assist ? <Text style={[styles.figure, { color }]}>{`−${bands.assist}`}</Text> : null}
      </View>
    );
  }
  return <Text style={[styles.colField, styles.figure, { color }]}>{load ?? '—'}</Text>;
}

function summary(t: (key: string, options?: Record<string, unknown>) => string, props: LedgerRowProps, key: 'rowDone' | 'rowUpcoming', name: string) {
  const parts = [props.units ? `${props.value} ${props.units}` : props.value];
  if (props.live && props.note) parts.push(t('liveWorkout.setNote'));
  if (props.bands && props.bands.colors.length > 0) parts.push(props.bands.assist ? t('ledger.withAssist', { value: props.bands.assist }) : t('bands.unknown'));
  if ((props.live || !props.bands?.colors.length) && props.withLoad !== false && props.load) parts.push(t('ledger.withLoad', { value: props.load }));
  if (props.rpe) parts.push(t('ledger.withRpe', { value: props.rpe }));
  if (props.tempo) parts.push(props.tempo);
  if (props.progression) parts.push(props.progression);
  return t(`ledger.${key}`, { set: name, value: parts.join(', ') });
}

/** The set number in a filled square: green while a done set is edited, blue for the set to fill. */
function NumberTag({ text, tone, warmup }: { text: string; tone: 'next' | 'edit'; warmup?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <View style={[styles.numberTag, { backgroundColor: tone === 'edit' ? palette.success : palette.accentStrong }]}>
      <Text style={[styles.numberTagText, warmup && styles.warmup, { color: tone === 'edit' ? palette.successText : palette.accentText }]}>{text}</Text>
    </View>
  );
}

/** "RPE 6.5" at 12 dp, the smallest text: the slot never gets narrower than this. */
const MARKS_WIDTH = 52;
/** Above this text size (times interface size) the slot would squeeze "12 reps" and "62.5 kg" onto two lines. */
const MARKS_BESIDE_MAX = 1;

/** Where the marks of a live row go: in a slot before the check, or on a line below the figures. */
function useMarksLayout() {
  const { fontScale, layoutScale, largeText } = useTheme();
  return {
    below: largeText || fontScale * layoutScale > MARKS_BESIDE_MAX,
    width: Math.ceil(MARKS_WIDTH * Math.max(1, layoutScale) * fontScale),
  };
}

/**
 * Note, clips, trophy and RPE of a live row. Every row reserves the same slot, also when it is empty, so the reps and
 * the load stay in line from row to row. With larger text there is no room beside them: the marks go on a
 * line below.
 */
function RowMarks({ note, clips, record, onRecordPress, rpe, hard }: LedgerRowProps) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { below, width } = useMarksLayout();
  const hasIcons = Boolean(note || (clips && clips > 0) || record);
  if (below && !hasIcons && !rpe) return null;
  return (
    <View testID="set-marks" style={below ? [styles.marksLine, { paddingLeft: styles.liveRowNumber.width + styles.row.gap }] : [styles.marks, { width }]}>
      {hasIcons ? <View style={styles.markIcons}>
        {note ? <Icon name="document-text-outline" size={13} color={palette.accentStrong} /> : null}
        {clips && clips > 0 ? <Icon name="videocam-outline" size={13} color={palette.accentStrong} /> : null}
        {record ? (
          onRecordPress ? (
            // Inside the row's own button: screen readers reach it as an action of the row.
            <Pressable
              accessible={false}
              accessibilityRole="none"
              hitSlop={10}
              onPress={(e) => {
                e.stopPropagation();
                tapFeedback();
                onRecordPress();
              }} style={pressable()}
            >
              <Icon name="trophy-outline" size={14} color={palette.record} />
            </Pressable>
          ) : (
            <Icon name="trophy-outline" size={13} color={palette.record} />
          )
        ) : null}
      </View> : null}
      {rpe ? <Text style={[styles.small, styles.liveRpe, { color: hard ? palette.accentStrong : palette.textMuted }]}>{t('ledger.withRpe', { value: rpe })}</Text> : null}
    </View>
  );
}

function StaticRow(props: LedgerRowProps & { done: boolean }) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const marks = useMarksLayout();
  const name = useSetName(props);
  const { done, withLoad = true } = props;
  const next = !done && props.next;
  const muted = !done && !next;
  const color = muted ? palette.textMuted : palette.text;
  if (props.live) {
    const current = Boolean(props.active || next);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={summary(t, props, done ? 'rowDone' : 'rowUpcoming', name)}
        accessibilityState={{ expanded: Boolean(props.active) }}
        accessibilityActions={props.onRecordPress ? [{ name: 'record', label: t('records.prExplainAction') }] : undefined}
        onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'record') props.onRecordPress?.(); }}
        onPress={() => { tapFeedback(); props.onOpen(); }} onLongPress={props.onMenu}
        style={pressable([styles.row, styles.liveRow, (props.progression || props.tempo || marks.below) && styles.wrapRow, { borderBottomColor: palette.border, backgroundColor: current || props.progression ? palette.accentSoft : 'transparent' }])}>
        <View style={styles.liveRowNumber}>
          <Text style={[styles.figure, { color: current ? palette.accentStrong : color }]}>{props.warmup ? setText(props.label, props.side) : setText(props.label, props.side).padStart(2, '0')}</Text>
        </View>
        <View style={styles.colField}>
          <Text style={[styles.figure, { color }]}>{[props.value, props.units].filter(Boolean).join(' ')}</Text>
        </View>
        {withLoad ? <View style={styles.colField}>
          <Text style={[styles.figure, { color }]}>{props.load ? `${props.load} kg` : '—'}</Text>
          {props.bands?.colors.length ? <View style={styles.bandsCell}>
            <Swatches colors={props.bands.colors} />
            <Text style={[styles.small, { color: palette.textMuted }]}>{props.bands.assist ? `−${props.bands.assist} kg` : '?'}</Text>
          </View> : null}
        </View> : null}
        {marks.below ? null : <RowMarks {...props} />}
        <View style={styles.colDone}><Icon name={done && !props.active ? 'checkmark' : props.active ? 'chevron-down' : 'chevron-forward'}
          size={17} color={done && !props.active ? palette.success : current ? palette.accentStrong : palette.textMuted} /></View>
        {marks.below ? <RowMarks {...props} /> : null}
        {props.tempo ? <Text style={[styles.small, styles.progressionLine, { color: palette.textMuted, paddingLeft: styles.liveRowNumber.width + styles.row.gap }]}>{props.tempo}</Text> : null}
        {props.progression ? <Text style={[styles.progression, styles.progressionLine, { color: palette.accentStrong }]}>{props.progression}</Text> : null}
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={summary(t, props, done ? 'rowDone' : 'rowUpcoming', name)}
      accessibilityHint={t('ledger.reopenHint')}
      accessibilityState={{ checked: done }}
      onPress={() => { tapFeedback(); props.onOpen(); }}
      onLongPress={() => { tapFeedback(); props.onMenu(); }}
      delayLongPress={450}
      style={pressable([styles.row, { borderBottomColor: palette.border }, next && [styles.railed, { backgroundColor: palette.accentSoft, borderLeftColor: palette.accentStrong }]])}
    >
      <View style={styles.colSet}>
        {next
          ? <NumberTag text={setText(props.label, props.side)} tone="next" warmup={props.warmup} />
          : <Text style={[styles.setLabel, { color }, props.warmup && styles.warmup]}>{setText(props.label, props.side)}</Text>}
      </View>
      <View style={[styles.colField, styles.valueMarks]}>
        <Text style={[styles.figure, { color }]}>{props.value}</Text>
        {props.rpe ? <Text style={[styles.small, { color: palette.textMuted }]}>{` · ${t('ledger.withRpe', { value: props.rpe })}`}</Text> : null}
        {next ? <Text style={[styles.statusTag, { color: palette.accentStrong }]}>{`  ${t('ledger.next')}`}</Text> : null}
      </View>
      {withLoad ? <LoadCell load={props.load} bands={props.bands} muted={muted} /> : null}
      <View style={styles.colDone}>
        {done
          ? <Icon name="checkmark" size={22} color={palette.success} />
          : <View style={[styles.box, next ? [styles.boxNext, { borderColor: palette.accentStrong, backgroundColor: palette.surface }] : { borderColor: palette.textMuted }]} />}
      </View>
    </Pressable>
  );
}

/** A finished set: tap reopens, hold opens the set menu. */
export function LedgerDoneRow(props: LedgerRowProps) {
  return <StaticRow {...props} done />;
}

/** A set still to do, muted. */
export function LedgerUpcomingRow(props: LedgerRowProps) {
  return <StaticRow {...props} done={false} />;
}

function Chip({ label, filled, open, onPress, colors }: { label: string; filled: boolean; open?: boolean; onPress: () => void; colors?: string[] }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const ink = useInk();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open ?? false }}
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      onPress={() => { tapFeedback(); onPress(); }}
      style={pressable([styles.chip, filled ? { borderColor: ink, borderStyle: 'solid' } : { borderColor: palette.textMuted, borderStyle: 'dashed' }, open && { backgroundColor: palette.surface }])}
    >
      {colors && colors.length > 0 ? <Swatches colors={colors} /> : null}
      <Text numberOfLines={1} style={[styles.chipText, { color: filled ? palette.text : palette.textMuted }]}>{label}</Text>
    </Pressable>
  );
}

function Field({ children, down, up, stacked }: { children: ReactNode; down?: ReactNode; up?: ReactNode; stacked: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const ink = useInk();
  const { palette } = useTheme();
  return (
    <View style={[styles.fieldBox, stacked ? styles.fieldStacked : styles.colField, { borderColor: ink, backgroundColor: palette.surface }]}>
      {down}
      <View style={styles.fieldValue}>{children}</View>
      {up}
    </View>
  );
}

/** The set in hand: value and load fields, the complete button, then the chips and an optional open picker. */
export function LedgerActiveRow(props: LedgerActiveRowProps) {
  return props.live ? <LiveSetEditor {...props} live={props.live} /> : <ClassicLedgerActiveRow {...props} />;
}

function LiveSetEditor({ label, live, note, bands, bandsInUse = false, side, valueField, valueDown, valueUp, loadField, loadDown, loadUp, withLoad, onFold, onMenu }: LedgerActiveRowProps & { live: NonNullable<LedgerActiveRowProps['live']> }) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  // "+ Load" shows the load stepper on a set without load; once a load is set it stays.
  const [loadOpen, setLoadOpen] = useState(false);
  const showLoad = withLoad || loadOpen;
  const chip = (key: string, icon: IconName, label: string, onPress: () => void, filled = false, dashed = false, colors?: string[]) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }} onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [styles.editorChip, { borderColor: dashed ? palette.accentStrong : palette.border, borderStyle: dashed ? 'dashed' : 'solid', backgroundColor: filled ? palette.accentSoft : palette.background, opacity: pressed ? 0.7 : 1 }]}>
      {colors && colors.length > 0 ? <Swatches colors={colors} /> : <Icon name={icon} size={15} color={dashed ? palette.accentStrong : palette.text} />}
      <Text style={[styles.editorChipText, { color: dashed ? palette.accentStrong : palette.text }]}>{label}</Text>
    </Pressable>
  );
  const chips = [
    live.hold && !live.done && !live.holding ? chip(
      'hold-mode',
      live.hold.mode === 'target' ? 'hourglass-outline' : 'timer-outline',
      t(live.hold.mode === 'target' ? 'logger.holdModeShortTarget' : 'logger.holdModeShortFree'),
      live.hold.onToggleMode,
      live.hold.mode === 'target',
    ) : null,
    live.hold && !live.done && !live.holding && live.hold.manualLabel ? chip(
      'hold-manual',
      'checkmark-circle-outline',
      live.hold.manualLabel,
      live.hold.onManual,
      false,
      true,
    ) : null,
    withLoad ? null : chip('load', loadOpen ? 'remove' : 'add', t('simple.load'), () => setLoadOpen(!loadOpen), loadOpen, !loadOpen),
    bands && (bands.colors.length > 0 || bandsInUse) ? chip('bands', 'git-commit-outline', bands.colors.length > 0 ? (bands.assist ? `−${bands.assist} kg` : t('bands.title')) : t('bands.title'), bands.onPress, bands.colors.length > 0, false, bands.colors) : null,
    live.rest ? chip('rest', 'timer-outline', t('logger.restChip', { value: live.rest.value }), live.rest.onPress, live.rest.filled) : null,
    live.tempo ? chip('tempo', 'pulse-outline', live.tempo.value, live.tempo.onPress, live.tempo.filled) : null,
    note && note.text ? chip('note', 'document-text-outline', note.text, note.onPress, true) : null,
    live.video && live.video.clips > 0 ? chip('video', 'play-circle-outline', t('logger.clip', { count: live.video.clips }), live.video.onPress, true) : null,
    onMenu ? chip('more', 'ellipsis-horizontal', t('logger.setDetailsChip'), onMenu) : null,
  ];
  return <Pressable accessible={false} accessibilityRole="none" onPress={onFold ? () => { tapFeedback(); onFold(); } : undefined} onLongPress={onMenu} delayLongPress={450}
    style={[styles.editor, { backgroundColor: palette.surface, borderColor: palette.accentStrong }]}>
    {live.badge || side || onFold ? (
      <View style={styles.editorTop}>
        {live.badge ? <Text style={[styles.editorBadge, { color: palette.accentStrong }]}>{live.badge}</Text> : <View />}
        <View style={styles.editorTopRight}>
          {live.both && !live.done ? (
            <Pressable accessibilityRole="button" accessibilityLabel={live.both.label} hitSlop={{ top: 12, bottom: 8, left: 8, right: 4 }}
              onPress={() => { tapFeedback(); live.both?.onPress(); }}
              style={pressable([styles.editorChip, { borderColor: palette.accentStrong, borderStyle: 'solid', backgroundColor: palette.accentSoft }])}>
              <Icon name="checkmark-done" size={15} color={palette.accentStrong} />
              <Text style={[styles.editorChipText, { color: palette.accentStrong }]}>L+R</Text>
            </Pressable>
          ) : null}
          {onFold ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('ledger.fold', { label: setText(label, side) })}
              accessibilityState={{ expanded: true }}
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              onPress={() => { tapFeedback(); onFold(); }}
              style={({ pressed }) => [styles.editorFoldBtn, pressed && { opacity: 0.6 }]}
            >
              <Icon name="chevron-up" size={18} color={palette.accentStrong} />
            </Pressable>
          ) : null}
        </View>
      </View>
    ) : null}
    <View style={[styles.liveFields, largeText && styles.liveFieldsStack]}>
      {live.holding && live.hold?.liveValue ? (
        <View style={[styles.liveHoldReadout, { backgroundColor: palette.surface, borderColor: palette.accentStrong }]}>
          {live.hold.phaseLabel ? <Text style={[styles.liveHoldPhase, { color: palette.accentStrong }]}>{live.hold.phaseLabel}</Text> : null}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.liveHoldClock, { color: palette.text }]}>{live.hold.liveValue}</Text>
        </View>
      ) : (
        <LiveField stacked={largeText} big label={live.fieldLabel} unit={live.unit} down={valueDown} up={valueUp}>{valueField}</LiveField>
      )}
      {showLoad ? <LiveField stacked={largeText} label={t('liveWorkout.addedLoad')} unit="kg" down={loadDown} up={loadUp}>{loadField}</LiveField> : null}
    </View>
    {live.comparable ? <Text style={[styles.comparable, { color: palette.textMuted }]}>{t('liveWorkout.comparable', { value: live.comparable })}{live.delta ? <Text style={[styles.delta, { color: live.delta.up ? palette.success : palette.textMuted }]}>{`  ${live.delta.text}`}</Text> : null}</Text> : null}
    {live.done ? live.rating : null}
    <View style={styles.editorChips}>{chips}</View>
    {live.inlineAction === false && !live.done ? null : (
      <Pressable accessibilityRole="button" accessibilityLabel={live.action} disabled={live.disabled}
        accessibilityState={{ disabled: live.disabled }}
        accessibilityHint={live.onManual ? t(live.holding ? 'logger.holdForceActiveHint' : 'logger.holdLongPressHint') : undefined}
        accessibilityActions={live.onManual ? [{ name: 'longpress', label: t('logger.markDoneNoTimer') }] : undefined}
        onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === 'longpress') live.onManual?.(); }}
        onPress={() => { tapFeedback(); live.onAction(); }} onLongPress={live.onManual} delayLongPress={400}
        // Reopening is rare: only logging a set gets the filled button.
        style={({ pressed }) => [styles.liveComplete, live.done ? { borderWidth: 1, borderColor: palette.border } : { backgroundColor: palette.accent }, { opacity: live.disabled || pressed ? 0.65 : 1 }]}>
        <Icon name={live.done ? 'arrow-undo' : live.holding ? 'stop' : live.onManual ? 'play' : 'checkmark'} size={live.done ? 16 : 20} color={live.done ? palette.textMuted : palette.accentText} />
        <Text style={[styles.liveCompleteText, { color: live.done ? palette.textMuted : palette.accentText }]}>{live.action}</Text>
      </Pressable>
    )}
  </Pressable>;
}

function LiveField({ stacked, big = false, label, unit, down, up, children }: { stacked: boolean; big?: boolean; label: string; unit?: string; down?: ReactNode; up?: ReactNode; children: ReactNode }) {
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  return <View style={[styles.liveField, stacked ? styles.liveFieldStacked : styles.liveFieldInline]}>
    {stacked || !unit ? <Text style={styles.fieldLabel}>{label}</Text> : null}
    <View style={[styles.liveStepper, big && styles.liveStepperBig, { backgroundColor: palette.background, borderColor: palette.text }]}>
      {down ? <View style={[styles.stepKey, { backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1 }]}>{down}</View> : null}
      <View style={styles.liveValue}>
        {children}
        {unit ? <Text style={[styles.unit, { color: palette.textMuted }]}>{unit}</Text> : null}
      </View>
      {up ? <View style={[styles.stepKey, { backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1 }]}>{up}</View> : null}
    </View>
  </View>;
}

function ClassicLedgerActiveRow(props: LedgerActiveRowProps) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const name = useSetName(props);
  const complete = props.completeSlot ?? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('ledger.complete')}
      hitSlop={6}
      onPress={() => { tapFeedback('success'); props.onComplete(); }}
      style={pressable([styles.completeBtn, largeText && styles.completeStacked, { backgroundColor: palette.accent }])}
    >
      <Icon name="checkmark" size={24} color={palette.accentText} />
      {largeText ? <Text style={[styles.completeText, { color: palette.accentText }]}>{t('ledger.complete')}</Text> : null}
    </Pressable>
  );
  const { rpe, form, rom, bands, rest, note, video } = props;
  const tone = props.tone ?? 'next';
  // The chips fold behind one quiet line, folded by default: the set reads as its numbers, the extras stay one tap away.
  const [chipsOpen, setChipsOpen] = useState(false);
  const summary = [
    rpe?.value != null ? t('ledger.withRpe', { value: rpe.value }) : null,
    form?.value != null ? `${t('ledger.form')} ${form.value}` : null,
    rom?.value != null ? `${t('ledger.rom')} ${rom.value}` : null,
    rest?.filled ? t('ledger.rest', { value: rest.value }) : null,
    note?.text ? t('logger.noteChip') : null,
    video && video.clips > 0 ? t('ledger.clips', { count: video.clips }) : null,
  ].filter(Boolean).join(' · ');
  const hasChips = Boolean(rpe || form || rom || bands || rest || note || video);
  const fold = hasChips ? (
    <ChipsFold
      label={t('logger.chipsFold').toUpperCase()}
      summary={summary}
      record={false}
      open={chipsOpen}
      onPress={() => { tapFeedback(); setChipsOpen(!chipsOpen); }}
      style={styles.chipsFold}
    />
  ) : null;
  const chips = !chipsOpen ? null : (
    <View style={[styles.chips, largeText && styles.chipsFlush]}>
      {rpe ? (
        <Chip
          label={`${rpe.value !== null ? t('ledger.withRpe', { value: rpe.value }) : t('ledger.rpe')}${rpe.target ? ` @${rpe.target}` : ''}`}
          filled={rpe.value !== null} open={rpe.open} onPress={rpe.onPress}
        />
      ) : null}
      {form ? <Chip label={form.value !== null ? `${t('ledger.form')} ${form.value}` : t('ledger.form')} filled={form.value !== null} open={form.open} onPress={form.onPress} /> : null}
      {rom ? <Chip label={rom.value !== null ? `${t('ledger.rom')} ${rom.value}` : t('ledger.rom')} filled={rom.value !== null} open={rom.open} onPress={rom.onPress} /> : null}
      {bands ? (
        bands.colors.length > 0
          ? <Chip label={`${bands.assist ? `−${bands.assist} ` : '? '}${t('ledger.kgCol')}`} colors={bands.colors} filled open={bands.open} onPress={bands.onPress} />
          : <Chip label={t('ledger.addBands')} filled={false} open={bands.open} onPress={bands.onPress} />
      ) : null}
      {rest ? <Chip label={t('ledger.rest', { value: rest.value })} filled={rest.filled ?? false} open={rest.open} onPress={rest.onPress} /> : null}
      {note ? <Chip label={note.text ? note.text : t('ledger.addNote')} filled={Boolean(note.text)} open={note.open} onPress={note.onPress} /> : null}
      {video ? <Chip label={video.clips > 0 ? t('ledger.clips', { count: video.clips }) : t('ledger.video')} filled={video.clips > 0} open={video.open} onPress={video.onPress} /> : null}
    </View>
  );
  return (
    // A tap on empty space folds the set, a held press opens its menu; buttons, fields and chips keep their own taps.
    // Screen readers fold it from the number button instead (this container is not an accessibility element).
    <Pressable
      accessible={false}
      accessibilityRole="none"
      onPress={props.onFold ? () => { tapFeedback(); props.onFold?.(); } : undefined}
      onLongPress={props.onMenu}
      delayLongPress={450}
      style={[styles.active, styles.railedActive, { backgroundColor: tone === 'edit' ? palette.successSoft : palette.accentSoft, borderLeftColor: tone === 'edit' ? palette.success : palette.accentStrong, borderBottomColor: palette.border }]}
    >
      {largeText ? (
        <View style={styles.stack}>
          <Text style={[styles.setLabel, styles.activeLabel, { color: palette.text }]}>{name}</Text>
          <Field stacked down={props.valueDown} up={props.valueUp}>{props.valueField}</Field>
          {props.withLoad ? <Field stacked down={props.loadDown} up={props.loadUp}>{props.loadField}</Field> : null}
          {complete}
        </View>
      ) : (
        <View style={styles.activeMain}>
          {props.onFold ? (
            // The number folds the set to one row like the others, so every set of the card can be folded at once.
            <Pressable accessibilityRole="button" accessibilityLabel={t('ledger.fold', { label: setText(props.label, props.side) })} hitSlop={{ top: 4, bottom: 4, left: 8, right: 4 }} onPress={() => { tapFeedback(); props.onFold?.(); }} style={({ pressed }) => [styles.colSet, styles.foldTap, pressed && { opacity: 0.6 }]}>
              <NumberTag text={setText(props.label, props.side)} tone={tone} warmup={props.warmup} />
            </Pressable>
          ) : (
            <View style={styles.colSet}>
              <NumberTag text={setText(props.label, props.side)} tone={tone} warmup={props.warmup} />
            </View>
          )}
          <Field stacked={false} down={props.valueDown} up={props.valueUp}>{props.valueField}</Field>
          {props.withLoad ? <Field stacked={false} down={props.loadDown} up={props.loadUp}>{props.loadField}</Field> : null}
          <View style={styles.colDone}>{complete}</View>
        </View>
      )}
      <View style={[styles.subRow, largeText && styles.chipsFlush]}>
      {bands && (bands.colors.length > 0 || props.bandsInUse) ? (
        // Bands stay in view on the set in hand: what helps, how much, one tap to change.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('ledger.bands')} ${bands.assist ? t('ledger.withAssist', { value: bands.assist }) : ''}`.trim()}
          hitSlop={{ top: 8, bottom: 8 }}
          onPress={() => { tapFeedback(); bands.onPress(); }}
          style={({ pressed }) => [styles.bandLine, pressed && { opacity: 0.6 }]}
        >
          {bands.colors.length > 0 ? <Swatches colors={bands.colors} /> : null}
          <Text style={[styles.bandText, { color: bands.colors.length > 0 ? palette.text : palette.textMuted }]}>{bands.colors.length === 0 ? t('ledger.noBands') : bands.assist ? `−${bands.assist} ${t('ledger.kgCol')}` : ''}</Text>
          <Text style={[styles.statusTag, { color: palette.accentStrong }]}>{bands.colors.length > 0 ? t('ledger.editBands') : t('ledger.addBands')}</Text>
        </Pressable>
      ) : null}
        {fold}
      </View>
      {chips}
      {props.panel}
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  liveHeader: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  liveRow: { minHeight: 42, paddingHorizontal: 4, paddingVertical: 6 },
  wrapRow: { flexWrap: 'wrap' },
  progressionLine: { flexBasis: '100%' },
  progression: { fontSize: 13, fontFamily: fonts.semibold },
  liveRowNumber: { minWidth: MIN_TOUCH_TARGET, width: 52, flexDirection: 'row', flexWrap: 'wrap', gap: 3, alignItems: 'center' },
  editor: { borderWidth: 1, borderRadius: radii.control, marginVertical: spacing.xs, marginHorizontal: 0, padding: 12, gap: 8 },
  editorTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  editorTopRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editorFoldBtn: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  editorBadge: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase', flexShrink: 1 },
  editorChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  editorChip: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderRadius: radii.control, maxWidth: '100%' },
  editorChipText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase', flexShrink: 1 },
  liveStepperBig: { minHeight: 52 },
  liveMeasurements: { borderTopWidth: 1, borderBottomWidth: 1, paddingHorizontal: 13, paddingVertical: 12, gap: 10 },
  liveFields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // Always nowrap + stretch when stacked: flexWrap: 'wrap' with column wraps children into a clipped second column on Android Yoga.
  liveFieldsStack: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch' },
  liveField: { gap: 3, minWidth: 0 },
  liveFieldStacked: { width: '100%', alignSelf: 'stretch' },
  liveFieldInline: { flexGrow: 1, flexBasis: 176 },
  fieldLabel: { fontFamily: fonts.semibold, fontSize: 13 },
  liveStepper: { width: '100%', minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.xs, borderWidth: 1, borderRadius: radii.control },
  stepKey: { flexShrink: 0, width: 44, minHeight: 40, justifyContent: 'center', alignItems: 'center', borderRadius: radii.control },
  liveValue: { flex: 1, minWidth: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: spacing.xs },
  liveHoldReadout: { width: '100%', alignSelf: 'stretch', minHeight: 72, borderWidth: 1.5, borderRadius: radii.control, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  liveHoldPhase: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  liveHoldClock: { fontFamily: fonts.monoBold, fontSize: 32, lineHeight: 38, fontVariant: ['tabular-nums'], textAlign: 'center' },
  unit: { fontFamily: fonts.monoSemibold, fontSize: 12 },
  comparable: { fontSize: 13, lineHeight: 18 },
  delta: { fontFamily: fonts.monoSemibold, fontSize: 13 },
  liveBands: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, padding: 12, minHeight: 44, borderBottomWidth: 1 },
  liveActions: { flexDirection: 'row', alignItems: 'stretch', gap: 8, padding: 12 },
  liveComplete: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, minHeight: 48, borderRadius: 4 },
  liveCompleteText: { fontFamily: fonts.semibold, fontSize: 16, flexShrink: 1 },
  // Every row starts 8 dp in, so the set number does not touch the card's edge.
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32, paddingLeft: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  headText: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16 },
  valueMarks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm },
  colSet: { width: 28, alignItems: 'flex-start', justifyContent: 'center' },
  colField: { flex: 1, minWidth: 0 },
  colDone: { width: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.xs, paddingLeft: spacing.sm },
  valueCell: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' },
  bandsCell: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  setLabel: { fontFamily: fonts.monoSemibold, fontSize: 15, lineHeight: 22 },
  activeLabel: { fontFamily: fonts.monoBold },
  foldTap: { minHeight: MIN_TOUCH_TARGET, alignItems: 'flex-start', justifyContent: 'center' },
  warmup: { textDecorationLine: 'underline', textDecorationStyle: 'dashed' },
  figure: { fontFamily: fonts.mono, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16 },
  liveRpe: { fontFamily: fonts.monoSemibold, textAlign: 'right' },
  // The slot reaches into the empty side of the check column, so the reps and the load keep more room.
  marks: { flexShrink: 0, alignItems: 'flex-end', justifyContent: 'center', rowGap: 2, marginLeft: -spacing.xs, marginRight: -spacing.lg },
  marksLine: { flexBasis: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm },
  markIcons: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  box: { width: 20, height: 20, borderWidth: 1, borderRadius: radii.small },
  swatch: { width: 12, height: 12, borderRadius: radii.small, borderWidth: 1 },
  active: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.xs + 2, gap: spacing.xs },
  // The rail replaces part of the 8 dp inset, so the set number stays in line with the other rows.
  railed: { borderLeftWidth: spacing.xs, paddingLeft: spacing.sm - spacing.xs },
  railedActive: { borderLeftWidth: spacing.xs },
  numberTag: { minWidth: 24, minHeight: 24, paddingHorizontal: 3, borderRadius: radii.small, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  numberTagText: { fontFamily: fonts.monoBold, fontSize: 13, lineHeight: 18 },
  statusTag: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  boxNext: { borderWidth: 2 },
  // Bands and the Details fold share one line under the fields; they wrap at large text.
  subRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, paddingLeft: spacing.xs + 28 + spacing.xs, paddingRight: spacing.sm },
  bandLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, minHeight: 32 },
  bandText: { fontFamily: fonts.monoSemibold, fontSize: 13 },
  activeMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.sm - spacing.xs },
  stack: { gap: spacing.sm, paddingHorizontal: spacing.xs },
  // 36 dp drawn: the − and + inside keep a 48 dp touch area through their hitSlop.
  fieldBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radii.control, minHeight: MIN_TOUCH_TARGET - 12, paddingHorizontal: spacing.xs },
  fieldStacked: { alignSelf: 'stretch' },
  fieldValue: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  completeBtn: { minWidth: 40, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control, flexDirection: 'row', gap: spacing.sm },
  completeStacked: { alignSelf: 'stretch', minHeight: MIN_TOUCH_TARGET, paddingHorizontal: spacing.md },
  completeText: { fontFamily: fonts.monoBold, fontSize: 15, lineHeight: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingLeft: spacing.xs + 28 + spacing.xs, alignItems: 'center' },
  chipsFlush: { paddingLeft: spacing.xs },
  chipsFold: {},
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 32, paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radii.control, maxWidth: '100%' },
  chipText: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, flexShrink: 1 },
});
