import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FixedClock } from '../clock';
import { AdmissionGuard } from './admission.guard';
import { AdmissionService } from './admission.service';

process.env.ADMISSION_SECRET = 'spec_only';

function setup() {
  const clock = new FixedClock();
  const admission = new AdmissionService(new JwtService(), clock);
  const guard = new AdmissionGuard(admission);
  const ctx = (req: object) =>
    ({ switchToHttp: () => ({ getRequest: () => req }) }) as ExecutionContext;
  const req = (token: string, fan: string, showId: string) => ({
    headers: { 'x-admission': token },
    signedCookies: { to_fan: fan },
    params: { id: showId },
  });
  return { clock, admission, guard, ctx, req };
}

describe('AdmissionGuard', () => {
  it('lets the right fan through on the right show', () => {
    const { admission, guard, ctx, req } = setup();
    const pass = admission.sign('fan1', 'showA');
    expect(guard.canActivate(ctx(req(pass, 'fan1', 'showA')))).toBe(true);
  });

  it('refuses a pass for show A on show B', () => {
    const { admission, guard, ctx, req } = setup();
    const pass = admission.sign('fan1', 'showA');
    expect(() => guard.canActivate(ctx(req(pass, 'fan1', 'showB')))).toThrow(
      UnauthorizedException,
    );
  });

  it('refuses a pass carried by a different fan', () => {
    const { admission, guard, ctx, req } = setup();
    const pass = admission.sign('fan1', 'showA');
    expect(() => guard.canActivate(ctx(req(pass, 'fan2', 'showA')))).toThrow(
      UnauthorizedException,
    );
  });

  it('refuses a missing header', () => {
    const { guard, ctx } = setup();
    const req = { headers: {}, signedCookies: { to_fan: 'f' }, params: {} };
    expect(() => guard.canActivate(ctx(req))).toThrow(UnauthorizedException);
  });

  it('accepts just inside 10 minutes and refuses at 10 minutes 1 second', () => {
    const { clock, admission, guard, ctx, req } = setup();
    const pass = admission.sign('fan1', 'showA');
    clock.advance(9 * 60_000 + 59_000);
    expect(guard.canActivate(ctx(req(pass, 'fan1', 'showA')))).toBe(true);
    clock.advance(2000);
    expect(() => guard.canActivate(ctx(req(pass, 'fan1', 'showA')))).toThrow(
      UnauthorizedException,
    );
  });
});
