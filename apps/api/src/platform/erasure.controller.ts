import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { ErasureCodeSent, ErasurePreview, ErasureResult } from '@octo/shared';
import { AdminGuard } from '../auth/auth.guards';
import { ErasureService } from './erasure.service';

/** Admin "Delete a number": preview, WhatsApp code to the number, then delete. */
@Controller('admin/erase')
@UseGuards(AdminGuard)
export class ErasureController {
  constructor(private readonly erasure: ErasureService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@Body() body: { phone?: string }): Promise<ErasurePreview> {
    return this.erasure.preview(body?.phone ?? '');
  }

  @Post('code')
  @HttpCode(200)
  sendCode(@Body() body: { phone?: string }): Promise<ErasureCodeSent> {
    return this.erasure.sendCode(body?.phone ?? '');
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(@Body() body: { phone?: string; code?: string }): Promise<ErasureResult> {
    return this.erasure.erase(body?.phone ?? '', body?.code ?? '');
  }
}
