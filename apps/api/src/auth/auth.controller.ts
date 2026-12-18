import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AdminGuard, Sess, SessionGuard } from './auth.guards';
import { AuthService, Session } from './auth.service';
import type { Me, PhoneLogin, TokenResponse } from '@octo/shared';
import { Wire } from '../common/wire';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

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
  me(@Sess() s: Session): Promise<Wire<Me>> {
    return this.auth.me(s);
  }
}
