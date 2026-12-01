import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { HoodStream } from './hood-stream';

const PING_MS = 15_000;

@Controller('hood')
export class HoodController {
  constructor(private readonly stream: HoodStream) {}

  @Get('stream')
  async open(@Res() res: Response) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Without this a reverse proxy holds the events back until its buffer fills.
      'X-Accel-Buffering': 'no',
    });
    let stop = () => {};
    // Proxies close idle connections; a comment line keeps this one open.
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    // Registered before the await: a client that leaves while the subscriber is still
    // connecting must not leave a listener behind.
    res.on('close', () => {
      clearInterval(ping);
      stop();
    });
    stop = await this.stream.watch((e) => {
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    });
    if (res.destroyed) stop();
    res.write(': ready\n\n');
  }
}
