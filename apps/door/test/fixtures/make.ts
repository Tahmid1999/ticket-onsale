// Run from api/, with ts-node told to emit CommonJS because this file sits outside api's tsconfig:
//   TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node","resolvePackageJsonExports":false}' \
//   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register ../apps/door/test/fixtures/make.ts > ../apps/door/test/fixtures/tickets.json
// Signs with the API's own code and a key that is thrown away, so the app is tested against the real format.
import { generateKeyPairSync } from 'node:crypto';
import { signTicket, type TicketPayload } from '../../../../api/src/tickets/signing';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const make = (t: string, s: string, d: number, seat: string, v = 1) =>
  signTicket({ t, s, d, seat, v } as TicketPayload, pem);

console.log(
  JSON.stringify(
    {
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
      good: make('t-1', 'show-1', 2, 'C-4-07'),
      otherDoor: make('t-2', 'show-1', 1, 'L-1-03'),
      refunded: make('t-3', 'show-1', 2, 'C-4-08'),
      otherShow: make('t-4', 'show-2', 2, 'C-4-07'),
      soldLater: make('t-5', 'show-1', 2, 'C-9-20'),
      newerFormat: make('t-6', 'show-1', 2, 'C-9-20', 2),
    },
    null,
    2,
  ),
);
