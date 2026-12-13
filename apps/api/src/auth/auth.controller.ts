import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { DirectoryService } from '../core/directory.service';
import { AdminGuard, Sess, SessionGuard } from './auth.guards';
import { AuthService, Session } from './auth.service';
import type { Me, PhoneLogin, TokenResponse } from '@octo/shared';
import { Wire } from '../common/wire';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly dir: DirectoryService,
    private readonly ai: AiService,
  ) {}

  @Post('admin/login')
  @HttpCode(200)
  async adminLogin(@Body() body: { username: string; password: string }): Promise<Wire<TokenResponse>> {
    return this.auth.adminLogin(body?.username, body?.password);
  }

  /** Simulator login: any valid mobile number. Unknown numbers land in owner onboarding. */
  @Post('phone/login')
  @HttpCode(200)
  async phoneLogin(@Body() body: { phone: string }): Promise<Wire<PhoneLogin>> {
    return this.auth.phoneLogin(body?.phone);
  }

  /** Admin opens the chat as a given phone, for testing. */
  @Post('impersonate')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  async impersonate(@Body() body: { phone: string }): Promise<Wire<TokenResponse>> {
    return this.auth.phoneLogin(body?.phone, 'admin');
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(@Sess() s: Session): Promise<Wire<Me>> {
    if (s.kind === 'admin') return { kind: 'admin' as const, username: s.sub };
    const actor = await this.dir.resolve(s.phone);
    const base = { kind: 'user' as const, phone: s.phone, via: s.via ?? 'phone', aiEngine: this.ai.engineName, aiReadsImages: this.ai.readsImages };
    if (actor.kind === 'user')
      return { ...base, name: actor.user.name, role: actor.user.role, company: actor.company.name, sites: actor.sites.map((x) => x.name) };
    if (actor.kind === 'trade') return { ...base, name: actor.trade.name, role: 'TRADE', company: actor.company.name, sites: actor.sites.map((x) => x.name) };
    if (actor.kind === 'dealer') return { ...base, name: actor.dealers[0].name, role: 'DEALER', company: '', sites: [] };
    return { ...base, name: null, role: 'UNKNOWN', company: '', sites: [] };
  }
}
