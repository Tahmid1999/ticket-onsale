import { once } from 'node:events';
import type { Server } from 'node:http';

export async function listen(http: Server, port: number) {
  await once(http.listen(port), 'listening');
}
