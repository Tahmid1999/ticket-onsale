export const CLOCK = Symbol('CLOCK');

export type Clock = { now(): Date };

export class SystemClock implements Clock {
  now() {
    return new Date();
  }
}

// Tests move time by hand; sleeping through an 8 minute hold would make them unusable.
export class FixedClock implements Clock {
  constructor(private t = new Date('2026-12-01T10:00:00Z')) {}

  now() {
    return new Date(this.t);
  }

  set(d: Date) {
    this.t = new Date(d);
  }

  advance(ms: number) {
    this.t = new Date(this.t.getTime() + ms);
  }
}
