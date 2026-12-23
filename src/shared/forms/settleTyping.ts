import { Keyboard, TextInput } from 'react-native';
import { AUTOSAVE_DELAY_MS } from '../components/ui';

/** Closes the field being typed in and waits for its value: on Android a tap on a button does not leave the field first. */
export async function settleTyping(): Promise<void> {
  const state = TextInput.State as unknown as { currentlyFocusedInput?: () => unknown; currentlyFocusedField?: () => unknown } | undefined;
  const typing = Boolean(state?.currentlyFocusedInput?.() ?? state?.currentlyFocusedField?.());
  if (!typing) return;
  Keyboard.dismiss();
  await new Promise((resolve) => setTimeout(resolve, AUTOSAVE_DELAY_MS + 50));
}
