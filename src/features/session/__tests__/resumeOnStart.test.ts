jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../repository', () => ({ findResumableWorkout: jest.fn() }));

/** A fresh module per test, as a new start of the app. */
function start(result: Promise<string | null>) {
  let resume!: () => Promise<void>;
  let push!: jest.Mock;
  jest.isolateModules(() => {
    push = jest.requireMock('expo-router').router.push;
    jest.requireMock('../repository').findResumableWorkout.mockReturnValue(result);
    resume = jest.requireActual('../resumeOnStart').resumeOnStart;
  });
  return { resume, push };
}

describe('resumeOnStart', () => {
  it('goes back into the workout left a moment ago, once per start', async () => {
    const { resume, push } = start(Promise.resolve('w1'));
    await resume();
    await resume();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith({ pathname: '/workout/[id]', params: { id: 'w1' } });
  });

  it('stays on Today without one, or when it cannot be read', async () => {
    for (const result of [Promise.resolve(null), Promise.reject(new Error('db'))]) {
      const { resume, push } = start(result);
      await resume();
      expect(push).not.toHaveBeenCalled();
    }
  });
});
