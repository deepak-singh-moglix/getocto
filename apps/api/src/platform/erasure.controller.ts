import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { ErasurePreview, ErasureResult } from '@octo/shared';
import { AdminGuard } from '../auth/auth.guards';
import { ErasureService } from './erasure.service';

/** Admin "Delete a number": preview, then delete after the admin confirms. */
@Controller('admin/erase')
@UseGuards(AdminGuard)
export class ErasureController {
  constructor(private readonly erasure: ErasureService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@Body() body: { phone?: string }): Promise<ErasurePreview> {
    return this.erasure.preview(body?.phone ?? '');
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(@Body() body: { phone?: string; fingerprint?: string }): Promise<ErasureResult> {
    return this.erasure.erase(body?.phone ?? '', body?.fingerprint ?? '');
  }
}
