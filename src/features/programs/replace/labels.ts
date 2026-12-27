import type { UserProgram, UserProgramSession } from '../../../domain/userProgram';

/** The name of a workout, with its week when the name alone does not say it (a method writes "W2 · Day 1"). */
export function workoutLabel(program: UserProgram, session: UserProgramSession): string {
  const group = program.recipe || program.layout !== 'weeks' ? null : program.groups?.find((item) => item.id === session.groupId);
  return group ? `${group.name} · ${session.name}` : session.name;
}
