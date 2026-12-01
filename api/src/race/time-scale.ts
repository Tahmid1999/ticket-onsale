// The race's 20 s hold and its slow bank screens are what make flaw 2 visible, so tests run
// the same race shrunk by this factor instead of waiting for it. Production leaves it at 1.
export const raceTimeScale = () => Number(process.env.RACE_TIME_SCALE || 1);
