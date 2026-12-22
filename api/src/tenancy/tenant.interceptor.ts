import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import type { OrgCtx } from '../org/roles.decorator';
import { tenantContext } from './tenant-context';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  // Runs the handler inside the context; a store set with enterWith in the guard would not reach it.
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { org?: OrgCtx }>();
    const workspaceId = req.org?.workspaceId;
    if (!workspaceId) return next.handle();
    return new Observable((sub) =>
      tenantContext.run({ workspaceId }, () => next.handle().subscribe(sub)),
    );
  }
}
