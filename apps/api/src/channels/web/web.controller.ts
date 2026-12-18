import { Body, Controller, Get, MessageEvent, Param, Post, Query, Res, Sse, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ChatList, ChatMessage, GroupCreated, SendResult } from '@octo/shared';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { Sess, SessionGuard } from '../../auth/auth.guards';
import type { Session } from '../../auth/auth.service';
import { Wire } from '../../common/wire';
import { WebChatService } from './web-chat.service';

/** HTTP face of the web channel. Access rules live in WebChatService. */
@Controller()
@UseGuards(SessionGuard)
export class WebChannelController {
  constructor(private readonly chat: WebChatService) {}

  @Get('web/chats')
  chats(@Sess() s: Session): Promise<Wire<ChatList>> {
    return this.chat.chats(s);
  }

  @Post('web/groups')
  createGroup(@Sess() s: Session, @Body() body: { name?: string; siteId?: string; members?: string[] }): Promise<Wire<GroupCreated>> {
    return this.chat.createGroup(s, body ?? {});
  }

  @Post('web/groups/:id/members')
  addMembers(@Sess() s: Session, @Param('id') id: string, @Body() body: { phones?: string[] }) {
    return this.chat.addMembers(s, id, body?.phones ?? []);
  }

  @Post('web/groups/:id/leave')
  leave(@Sess() s: Session, @Param('id') id: string) {
    return this.chat.leave(s, id);
  }

  @Post('web/messages')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 16 * 1024 * 1024 } }))
  inbound(@Sess() s: Session, @Body() body: Record<string, string>, @UploadedFile() file?: Express.Multer.File): Promise<Wire<SendResult>> {
    return this.chat.send(s, body ?? {}, file);
  }

  @Get('web/messages')
  history(@Sess() s: Session, @Query('phone') phone?: string, @Query('conv') conv?: string, @Query('limit') limit = '300'): Promise<Wire<ChatMessage[]>> {
    return this.chat.history(s, phone, conv, limit);
  }

  @Sse('web/stream')
  stream(@Sess() s: Session): Observable<MessageEvent> {
    return this.chat.stream(s);
  }

  @Get('media/:id')
  async file(@Sess() s: Session, @Param('id') id: string, @Res() res: Response) {
    const m = await this.chat.media(s, id);
    res.setHeader('Content-Type', m.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (m.filename) res.setHeader('Content-Disposition', `inline; filename="${m.filename.replace(/"/g, '')}"`);
    await this.chat.writeMedia(m, res);
  }
}
