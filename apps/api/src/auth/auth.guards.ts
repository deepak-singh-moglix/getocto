import { CanActivate, createParamDecorator, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService, Session } from './auth.service';

/** Bearer header, or `?token=` for EventSource and <img>/<audio> URLs that cannot send headers. */
function tokenOf(req: any): string | undefined {
  const h = req.headers?.authorization as string | undefined;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  return typeof req.query?.token === 'string' ? req.query.token : undefined;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const s = this.auth.verify(tokenOf(req));
    if (!s) throw new UnauthorizedException();
    req.session = s;
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const s = this.auth.verify(tokenOf(req));
    if (!s || s.kind !== 'admin') throw new UnauthorizedException();
    req.session = s;
    return true;
  }
}

export const Sess = createParamDecorator((_: unknown, ctx: ExecutionContext): Session => ctx.switchToHttp().getRequest().session);
