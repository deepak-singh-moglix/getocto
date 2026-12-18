import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  MessageEvent,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { Model, Types } from 'mongoose';
import { filter, interval, map, merge, Observable, startWith } from 'rxjs';
import { Sess, SessionGuard } from '../../auth/auth.guards';
import type { Session } from '../../auth/auth.service';
import { normalizePhone } from '../../common/util';
import { DirectoryService } from '../../core/directory.service';
import { EventsService, LiveEvent } from '../../core/events.service';
import { GroupService, groupKey, isGroupKey } from '../../core/group.service';
import { MessagingService } from '../../core/messaging.service';
import { GROUP_HELP } from '../../flows/admin.flow';
import { MediaService } from '../../core/media.service';
import { RouterService } from '../../flows/router.service';
import { MessageLog } from '../../schemas';
import { InboundMessage } from '../channel.types';
import type { ChatList, ChatMessage, GroupCreated, SendResult } from '@octo/shared';
import { Wire } from '../../common/wire';

/**
 * HTTP face of the web channel. A user session can only send as, read, stream and download
 * for its own phone and the groups it is a member of; an admin session can read any chat
 * (and stream everything).
 */
@Controller()
@UseGuards(SessionGuard)
export class WebChannelController {
  constructor(
    private readonly router: RouterService,
    private readonly events: EventsService,
    private readonly media: MediaService,
    @InjectModel('MessageLog') private readonly logs: Model<MessageLog>,
    private readonly groups: GroupService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  /** Conversations a session may read: its own phone and its groups. */
  private canRead(s: Session, conv: string) {
    if (s.kind === 'admin') return true;
    return conv === s.phone || (isGroupKey(conv) && this.groups.isMember(conv, s.phone));
  }

  /** The chat list: the 1:1 chat with OCTO plus every group this phone is in. */
  @Get('web/chats')
  async chats(@Sess() s: Session): Promise<Wire<ChatList>> {
    if (s.kind !== 'user') throw new ForbiddenException();
    const groups = await this.groups.forPhone(s.phone);
    const phones = [...new Set(groups.flatMap((g) => g.members))];
    // Names of the people in this phone's groups, from those groups' companies only.
    const companyId = { $in: [...new Set(groups.map((g) => String(g.companyId)))].map((id) => new Types.ObjectId(id)) };
    const [users, dealers] = await Promise.all([
      this.dir.users.find({ companyId, phone: { $in: phones } }).lean(),
      this.dir.dealers.find({ companyId, phone: { $in: phones } }).lean(),
    ]);
    const actor = await this.dir.resolve(s.phone);
    const sites = actor.kind === 'user' ? actor.sites : [];
    const allSites = groups.length
      ? await this.dir.sites.find({ companyId, _id: { $in: groups.map((g) => g.siteId).filter((x): x is Types.ObjectId => !!x) } }).lean()
      : [];
    const person = (phone: string) => {
      const u = users.find((x) => x.phone === phone);
      if (u) return { phone, name: u.name, role: u.role };
      const d = dealers.find((x) => x.phone === phone);
      return d ? { phone, name: d.name, role: 'DEALER' as const } : { phone, name: `+${phone}`, role: 'UNKNOWN' as const };
    };
    const lasts = await this.logs
      .aggregate([
        { $match: { phone: { $in: [s.phone, ...groups.map(groupKey)] } } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$phone', m: { $first: '$$ROOT' } } },
      ])
      .exec();
    const last = (k: string) => lasts.find((x) => x._id === k)?.m ?? null;
    return {
      sites: sites.map((x) => ({ id: String(x._id), name: x.name })),
      canCreateGroups: actor.kind === 'user',
      chats: [
        { key: s.phone, kind: 'direct' as const, name: 'OCTO', last: last(s.phone) },
        ...groups.map((g) => ({
          key: groupKey(g),
          kind: 'group' as const,
          id: String(g._id),
          name: g.name,
          site: allSites.find((x) => String(x._id) === String(g.siteId))?.name ?? null,
          siteId: g.siteId ? String(g.siteId) : null,
          members: g.members.map(person),
          last: last(groupKey(g)),
        })),
      ],
    };
  }

  /** Creates a group with OCTO in it. The creator must be a registered owner/engineer. */
  @Post('web/groups')
  async createGroup(@Sess() s: Session, @Body() body: { name?: string; siteId?: string; members?: string[] }): Promise<Wire<GroupCreated>> {
    if (s.kind !== 'user') throw new ForbiddenException();
    const actor = await this.dir.resolve(s.phone);
    if (actor.kind !== 'user') throw new ForbiddenException('Pehle OCTO par register karein');
    const name = (body.name ?? '').trim();
    if (!name) throw new BadRequestException('Group name required');
    const site = body.siteId ? actor.sites.find((x) => String(x._id) === body.siteId) : null;
    if (body.siteId && !site) throw new BadRequestException('Unknown site');
    const members = [s.phone, ...(body.members ?? []).map(normalizePhone).filter((p) => p.length >= 12)];
    const g = await this.groups.create({ companyId: actor.company._id, name, siteId: site?._id ?? null, channel: 'web', members, createdBy: actor.user._id });
    const key = groupKey(g);
    await this.dir.setState(key, { channel: 'web' });
    await this.messaging.send(key, {
      kind: 'text',
      text: `👋 ${actor.user.name} ne group *${g.name}* banaya${site ? ` (site: *${site.name}*)` : ''}.\n\n${GROUP_HELP}`,
    });
    this.events.emit({ type: 'data-changed', companyId: String(actor.company._id) });
    return { id: String(g._id), key };
  }

  @Post('web/groups/:id/members')
  async addMembers(@Sess() s: Session, @Param('id') id: string, @Body() body: { phones?: string[] }) {
    if (s.kind !== 'user' || !Types.ObjectId.isValid(id)) throw new ForbiddenException();
    const key = `g:${id}`;
    if (!this.groups.isMember(key, s.phone)) throw new ForbiddenException();
    const phones = (body.phones ?? []).map(normalizePhone).filter((p) => p.length >= 12);
    if (!phones.length) throw new BadRequestException('phone required');
    const g = await this.groups.addMembers(new Types.ObjectId(id), phones);
    await this.messaging.send(key, { kind: 'text', text: `➕ ${phones.map((p) => `+${p}`).join(', ')} group mein add hue.` });
    return { members: g?.members ?? [] };
  }

  @Post('web/groups/:id/leave')
  async leave(@Sess() s: Session, @Param('id') id: string) {
    if (s.kind !== 'user' || !Types.ObjectId.isValid(id)) throw new ForbiddenException();
    const key = `g:${id}`;
    if (!this.groups.isMember(key, s.phone)) throw new ForbiddenException();
    await this.groups.removeMember(new Types.ObjectId(id), s.phone);
    await this.messaging.send(key, { kind: 'text', text: `👋 +${s.phone} ne group chhod diya.` });
    return { ok: true };
  }

  @Post('web/messages')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 16 * 1024 * 1024 } }))
  async inbound(@Sess() s: Session, @Body() body: Record<string, string>, @UploadedFile() file?: Express.Multer.File): Promise<Wire<SendResult>> {
    if (s.kind !== 'user') throw new ForbiddenException('Log in with a phone number to chat');
    const from = s.phone;
    if (!body.text && !file && !body.interactiveId && !body.contactPhone && !body.latitude) throw new BadRequestException('empty message');
    const groupId = body.groupId || undefined;
    if (groupId && (!Types.ObjectId.isValid(groupId) || !this.groups.isMember(`g:${groupId}`, from)))
      throw new ForbiddenException('Not a member of this group');
    const mime = file?.mimetype ?? '';
    const contacts = body.contactPhone ? [{ name: (body.contactName || '').trim().slice(0, 60), phone: body.contactPhone.replace(/\D/g, '') }] : undefined;
    const msg: InboundMessage = {
      channel: 'web',
      externalId: body.clientId || randomUUID(),
      from,
      timestamp: new Date(),
      type: body.interactiveId
        ? 'interactive'
        : contacts
          ? 'contacts'
          : !file && !body.text && body.latitude
            ? 'location'
            : file
              ? mime.startsWith('audio/')
                ? 'audio'
                : mime.startsWith('image/')
                  ? 'image'
                  : 'document'
              : 'text',
      text: contacts ? contacts.map((c) => `📇 ${c.name} ${c.phone}`).join('\n') : body.text || undefined,
      contacts,
      media: file ? { buffer: file.buffer, mimeType: mime, filename: file.originalname } : undefined,
      interactive: body.interactiveId ? { id: body.interactiveId, title: body.interactiveTitle ?? body.interactiveId } : undefined,
      forwarded: body.forwarded === 'true',
      group: groupId ? { id: groupId } : undefined,
      location: body.latitude && body.longitude ? { latitude: Number(body.latitude), longitude: Number(body.longitude) } : undefined,
    };
    const log = await this.router.accept(msg, { transcriptHint: body.transcriptHint || undefined });
    return { accepted: !!log, message: log };
  }

  @Get('web/messages')
  async history(@Sess() s: Session, @Query('phone') phone?: string, @Query('conv') conv?: string, @Query('limit') limit = '300'): Promise<Wire<ChatMessage[]>> {
    const p = conv && isGroupKey(conv) ? conv : s.kind === 'user' ? s.phone : isGroupKey(phone) ? phone! : normalizePhone(phone ?? '');
    if (!p) throw new BadRequestException('phone required');
    if (!this.canRead(s, p)) throw new ForbiddenException();
    const rows = await this.logs
      .find({ phone: p })
      .sort({ createdAt: -1, _id: -1 })
      .limit(Math.min(+limit || 300, 1000))
      .lean();
    return rows.reverse();
  }

  @Sse('web/stream')
  stream(@Sess() s: Session): Observable<MessageEvent> {
    const mine = (e: LiveEvent) =>
      s.kind === 'admin' ||
      (e.type === 'message' && this.canRead(s, e.message.phone)) ||
      (e.type === 'typing' && this.canRead(s, e.phone)) ||
      e.type === 'data-changed';
    // The first ping goes out at once, so the client can tell a live stream from one a proxy
    // is holding back (Cloudflare quick tunnels do) and fall back to polling.
    return merge(
      this.events.stream.pipe(
        filter(mine),
        map((e) => ({ data: e }) as MessageEvent),
      ),
      interval(25_000).pipe(
        startWith(0),
        map(() => ({ data: { type: 'ping' } }) as MessageEvent),
      ),
    );
  }

  @Get('media/:id')
  async file(@Sess() s: Session, @Param('id') id: string, @Res() res: Response) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException();
    const m = await this.media.get(id);
    if (!m) throw new NotFoundException();
    if (s.kind === 'user' && m.phone !== s.phone) {
      // Media someone else uploaded is visible only if it was sent into this user's chat.
      const oid = new Types.ObjectId(id);
      const convs = [s.phone, ...(await this.groups.forPhone(s.phone)).map(groupKey)];
      const shown = await this.logs.exists({ phone: { $in: convs }, $or: [{ mediaId: oid }, { 'payload.headerMediaId': id }, { 'payload.mediaId': id }] });
      // The owner sees every photo / bill of their company (dashboard gallery).
      const owner = !shown && m.companyId ? await this.dir.users.exists({ phone: s.phone, role: 'OWNER', companyId: m.companyId, active: true }) : null;
      if (!shown && !owner) throw new NotFoundException();
    }
    res.setHeader('Content-Type', m.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (m.filename) res.setHeader('Content-Disposition', `inline; filename="${m.filename.replace(/"/g, '')}"`);
    await this.media.send(m, res);
  }
}
