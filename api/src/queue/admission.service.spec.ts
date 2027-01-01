import crypto from 'node:crypto';
import { FixedClock } from '../clock';

process.env.ADMISSION_SECRET = 'spec_only';

describe('AdmissionService', () => {
  afterEach(() => jest.restoreAllMocks());

  // Counted, not timed. A failed parse costs far more than the signature itself, and a
  // push pass used to sign for every admitted fan.
  it('never tries the secret as a PEM key', () => {
    const parses = [
      jest.spyOn(crypto, 'createPrivateKey'),
      jest.spyOn(crypto, 'createPublicKey'),
    ];
    // jsonwebtoken picks both functions up when it loads, so it has to load after the spies.
    jest.resetModules();
    const { AdmissionService } = jest.requireActual<
      typeof import('./admission.service')
    >('./admission.service');
    const admission = new AdmissionService(new FixedClock());

    const pass = admission.sign('fan1', 'showA');
    expect(admission.verify(pass)).toMatchObject({
      sub: 'fan1',
      show: 'showA',
    });
    expect(parses.map((p) => p.mock.calls.length)).toEqual([0, 0]);
  });
});
