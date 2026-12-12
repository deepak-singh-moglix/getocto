import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Sess, SessionGuard } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { DashboardService } from './dashboard.service';

/** A dashboard session comes from a WhatsApp magic link or OTP, never the phone-only simulator login. */
function dashUser(s: Session) {
  if (s.kind !== 'user' || !['magic', 'otp'].includes(s.via ?? '')) throw new ForbiddenException('Open the dashboard from the WhatsApp link or log in with the code.');
  return s.phone;
}

@Controller('dash')
export class DashboardController {
  constructor(private readonly dash: DashboardService) {}

  @Post('magic')
  @HttpCode(200)
  magic(@Body() body: { token: string }) {
    return this.dash.magic(body?.token);
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(@Body() body: { phone: string }) {
    return this.dash.requestOtp(body?.phone);
  }

  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(@Body() body: { phone: string; code: string }) {
    return this.dash.verifyOtp(body?.phone, body?.code);
  }

  @Get('summary')
  @UseGuards(SessionGuard)
  summary(@Sess() s: Session) {
    return this.dash.summary(dashUser(s));
  }

  @Get('export.csv')
  @UseGuards(SessionGuard)
  async csv(@Sess() s: Session, @Res() res: Response) {
    const { filename, body } = await this.dash.csv(dashUser(s));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }
}
