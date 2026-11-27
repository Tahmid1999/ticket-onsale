import { sign, verify } from 'node:crypto';

export interface TicketPayload {
  t: string; // ticket id
  s: string; // show id
  d: number; // door
  seat: string; // seat label
  v: 1;
}

// Wire format: body + '.' + sig, both base64url.
//   body = base64url(JSON.stringify(payload)), keys in the order t, s, d, seat, v
//   sig  = base64url(ed25519 signature over the UTF-8 bytes of the body *string*,
//          i.e. the base64url text, not the decoded JSON)
// The door app checks sig against the body text as scanned, then decodes the body.
export function signTicket(p: TicketPayload, privateKeyPem: string): string {
  const body = Buffer.from(JSON.stringify(p)).toString('base64url');
  const sig = sign(null, Buffer.from(body), privateKeyPem).toString(
    'base64url',
  );
  return `${body}.${sig}`;
}

export function verifyTicket(
  qr: string,
  publicKeyPem: string,
): TicketPayload | null {
  try {
    const parts = qr.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [body, sig] = parts;
    const ok = verify(
      null,
      Buffer.from(body),
      publicKeyPem,
      Buffer.from(sig, 'base64url'),
    );
    if (!ok) return null;
    const p = JSON.parse(
      Buffer.from(body, 'base64url').toString(),
    ) as TicketPayload;
    return p;
  } catch {
    return null;
  }
}
