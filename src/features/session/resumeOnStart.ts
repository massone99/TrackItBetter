import { router } from 'expo-router';
import { findResumableWorkout } from './repository';

let checked = false;

/**
 * Goes back into a workout in progress left a short while ago, on top of Today (so Back goes there): Android often
 * closes the app between two sets. Once per start of the app.
 */
export async function resumeOnStart(): Promise<void> {
  if (checked) return;
  checked = true;
  const id = await findResumableWorkout(Date.now()).catch(() => null);
  if (id) router.push({ pathname: '/workout/[id]', params: { id } });
}
