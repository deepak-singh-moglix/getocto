import { Controller, Get, Head, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { InvoiceShareRow } from '@octo/shared';
import type { Request, Response } from 'express';
import { Sess, SessionGuard } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';
import { dashUser } from '../dashboard/dashboard.controller';
import { SharingService } from './sharing.service';

/** Shared PDFs: the public link a person opens (no login; the token is the key), and the owner's list. */
@Controller()
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  /** GET counts as an open; HEAD and link-preview bots do not. */
  @Get('s/:token')
  @Head('s/:token')
  async open(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    const f = await this.sharing.open(token, String(req.headers['user-agent'] ?? ''), req.method);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(f.body);
  }

  /** Owner portal: what was shared, with whom, and how often each opened it. */
  @Get('dash/shares')
  @UseGuards(SessionGuard)
  async list(@Sess() s: Session): Promise<Wire<InvoiceShareRow>[]> {
    return this.sharing.latestFor(dashUser(s));
  }
}
