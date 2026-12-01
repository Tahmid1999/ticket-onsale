import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { fanIdFrom } from '../fans/fan-cookie';
import { AdmissionService } from './admission.service';

@Injectable()
export class AdmissionGuard implements CanActivate {
  constructor(private readonly admission: AdmissionService) {}

  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    const token = req.headers['x-admission'];
    if (typeof token !== 'string') throw new UnauthorizedException();
    const claims = this.admission.verify(token);
    const params = req.params as Record<string, string | undefined>;
    const showId = params.id ?? params.showId;
    // The pass is bound to one fan and one show; a copied token must not work elsewhere.
    if (claims.sub !== fanIdFrom(req) || claims.show !== showId) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
