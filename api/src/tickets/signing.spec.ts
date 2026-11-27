import { generateKeyPairSync } from 'node:crypto';
import { signTicket, verifyTicket } from './signing';

function keys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    priv: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    pub: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

const payload = { t: 'tkt1', s: 'show1', d: 2, seat: 'C-4-07', v: 1 as const };

describe('ticket signing', () => {
  it('round-trips a signed ticket', () => {
    const { priv, pub } = keys();
    const qr = signTicket(payload, priv);
    expect(verifyTicket(qr, pub)).toEqual(payload);
  });

  it('keeps the payload keys in the agreed order', () => {
    const { priv } = keys();
    const body = signTicket(payload, priv).split('.')[0];
    expect(Buffer.from(body, 'base64url').toString()).toBe(
      '{"t":"tkt1","s":"show1","d":2,"seat":"C-4-07","v":1}',
    );
  });

  it('returns null when one byte of the payload changes', () => {
    const { priv, pub } = keys();
    const [body, sig] = signTicket(payload, priv).split('.');
    const bytes = Buffer.from(body, 'base64url');
    bytes[10] ^= 1;
    expect(
      verifyTicket(`${bytes.toString('base64url')}.${sig}`, pub),
    ).toBeNull();
  });

  it('returns null for a signature from another key', () => {
    const a = keys();
    const b = keys();
    expect(verifyTicket(signTicket(payload, a.priv), b.pub)).toBeNull();
  });

  it.each(['', 'garbage', 'a.b.c', '.', 'e30.', '!!!.???'])(
    'returns null for malformed input %j',
    (qr) => {
      expect(verifyTicket(qr, keys().pub)).toBeNull();
    },
  );

  it('returns null for a bad public key', () => {
    const { priv } = keys();
    expect(verifyTicket(signTicket(payload, priv), 'not a pem')).toBeNull();
  });
});
