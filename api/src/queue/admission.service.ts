import { createSecretKey } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CLOCK, type Clock } from '../clock';

export const PASS_MS = 10 * 60_000;

export interface PassClaims {
  sub: string;
  show: string;
}

@Injectable()
export class AdmissionService {
  // A ready key, not the text: given text, jsonwebtoken first tries to read it as a PEM key,
  // on every call, and that costs far more than the signature.
  private readonly jwt = new JwtService({
    secret: createSecretKey(Buffer.from(process.env.ADMISSION_SECRET!)),
  });

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  private nowSeconds() {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  // iat/exp and the verify timestamp come from CLOCK so a FixedClock can expire a pass.
  // A pass re-sent on a later poll keeps the admission's own window, so polling cannot
  // stretch ten minutes into a pass that never runs out.
  sign(fanId: string, showId: string, admittedAt = this.clock.now()) {
    const ms = admittedAt.getTime();
    return this.jwt.sign(
      {
        sub: fanId,
        show: showId,
        iat: Math.floor(ms / 1000),
        exp: Math.ceil((ms + PASS_MS) / 1000),
      },
      { algorithm: 'HS256' },
    );
  }

  verify(token: string): PassClaims {
    try {
      return this.jwt.verify<PassClaims>(token, {
        algorithms: ['HS256'],
        clockTimestamp: this.nowSeconds(),
      });
    } catch {
      throw new UnauthorizedException('bad admission pass');
    }
  }
}
