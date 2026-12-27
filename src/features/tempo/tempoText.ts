import type { TFunction } from 'i18next';
import type { Tempo } from '../../domain/tempo';

/** "Lower in 3 s, hold 1 s at the bottom, lift as fast as you can." */
export function tempoSentence(tempo: Tempo, t: TFunction): string {
  const text = [
    tempo.down > 0 ? t('tempo.say.down', { value: tempo.down }) : t('tempo.say.drop'),
    tempo.bottom > 0 ? t('tempo.say.bottom', { value: tempo.bottom }) : null,
    tempo.up > 0 ? t('tempo.say.up', { value: tempo.up }) : t('tempo.say.fast'),
    tempo.top > 0 ? t('tempo.say.top', { value: tempo.top }) : null,
  ].filter(Boolean).join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
