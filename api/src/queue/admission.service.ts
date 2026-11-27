import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CLOCK, type Clock } from '../clock';

const PASS_SECONDS = 10 * 60;

export interface PassClaims {
  sub: string;
  show: string;
}

@Injectable()
export class AdmissionService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private nowSeconds() {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  // iat/exp and the verify timestamp come from CLOCK so a FixedClock can expire a pass.
  sign(fanId: string, showId: string) {
    const iat = this.nowSeconds();
    return this.jwt.sign(
      { sub: fanId, show: showId, iat, exp: iat + PASS_SECONDS },
      { secret: process.env.ADMISSION_SECRET, algorithm: 'HS256' },
    );
  }

  verify(token: string): PassClaims {
    try {
      return this.jwt.verify<PassClaims>(token, {
        secret: process.env.ADMISSION_SECRET,
        algorithms: ['HS256'],
        clockTimestamp: this.nowSeconds(),
      });
    } catch {
      throw new UnauthorizedException('bad admission pass');
    }
  }
}
