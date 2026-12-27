import { Injectable, Logger } from '@nestjs/common';
import { GROUP_PREFIX, GroupService, isGroupKey } from '../../core/group.service';
import { MediaService } from '../../core/media.service';
import { ChannelAdapter, InboundMessage, OutboundMessage, SendContext } from '../channel.types';
type TemplateMessage = Extract<OutboundMessage, { kind: 'template' }>;
import { config } from '../../config';
import { NO_PHOTO_PNG } from './no-photo';
import { TEMPLATES, templateProblem } from './templates';

const NO_PHOTO_KEY = 'no-photo';

/** Group lifecycle webhook (`group_lifecycle_update`): the result of a create-group call. */
export interface GroupEvent {
  type: string;
  groupId?: string;
  requestId?: string;
  subject?: string;
  inviteLink?: string;
  error?: string;
}

/**
 * WhatsApp Cloud API adapter (Meta Graph API). Enabled when WA_PHONE_NUMBER_ID and
 * WA_ACCESS_TOKEN are set.
 *
 * Groups (Groups API, Official Business Accounts only): sent with recipient_type "group";
 * inbound group messages carry messages[].group_id. Interactive messages are not supported
 * in groups, so buttons/lists are sent there as text with the options spelled out.
 */
@Injectable()
export class WhatsAppAdapter implements ChannelAdapter {
  readonly name = 'whatsapp' as const;
  private readonly log = new Logger(WhatsAppAdapter.name);
  private readonly version = config.whatsapp.graphVersion;
  private readonly phoneId = config.whatsapp.phoneNumberId;
  private readonly token = config.whatsapp.accessToken;
  private readonly uploaded = new Map<string, string>(); // our media id → WA media id

  constructor(
    private readonly media: MediaService,
    private readonly groups: GroupService,
  ) {}

  get enabled() {
    return !!(this.phoneId && this.token);
  }

  private url(path: string) {
    return `${config.whatsapp.graphUrl}/${this.version}/${path}`;
  }

  private async graph(path: string, body: any, method: 'POST' | 'GET' = 'POST') {
    const res = await fetch(this.url(path), {
      method,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
    });
    const json: any = await res.json();
    if (!res.ok) throw new Error(`Graph ${res.status}: ${JSON.stringify(json.error ?? json)}`);
    return json;
  }

  /** Uploads our stored media to WhatsApp once and caches the WA media id. */
  private async waMediaId(mediaId: string): Promise<string> {
    const cached = this.uploaded.get(mediaId);
    if (cached) return cached;
    const m = await this.media.get(mediaId);
    if (!m) throw new Error(`media ${mediaId} not found`);
    const id = await this.upload(await this.media.read(m), m.mimeType, m.filename ?? m.storageKey);
    this.uploaded.set(mediaId, id);
    return id;
  }

  /** The "no photo" card, for an image template sent without a photo (Meta requires the header). */
  private async noPhotoId(): Promise<string> {
    const cached = this.uploaded.get(NO_PHOTO_KEY);
    if (cached) return cached;
    const id = await this.upload(NO_PHOTO_PNG, 'image/png', 'no-photo.png');
    this.uploaded.set(NO_PHOTO_KEY, id);
    return id;
  }

  private async upload(buffer: Buffer, mimeType: string, filename: string): Promise<string> {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
    const res = await fetch(this.url(`${this.phoneId}/media`), { method: 'POST', headers: { Authorization: `Bearer ${this.token}` }, body: form });
    const json: any = await res.json();
    if (!res.ok) throw new Error(`media upload ${res.status}: ${JSON.stringify(json)}`);
    return json.id;
  }

  /** The header component an approved template needs: the message's media, or the no-photo card. */
  private async templateHeader(msg: TemplateMessage): Promise<any[]> {
    const kind = TEMPLATES[msg.name]?.header;
    if (!kind) return [];
    if (!msg.headerMediaId && kind === 'document') throw new Error(`template ${msg.name} needs a document header`);
    const id = msg.headerMediaId ? await this.waMediaId(msg.headerMediaId) : await this.noPhotoId();
    const param = kind === 'image' ? { type: 'image', image: { id } } : { type: 'document', document: { id, filename: msg.headerFilename } };
    return [{ type: 'header', parameters: [param] }];
  }

  async send(to: string, msg: OutboundMessage, _ctx: SendContext) {
    if (!this.enabled) throw new Error('WhatsApp channel not configured');
    let base: any = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
    if (isGroupKey(to)) {
      const g = await this.groups.byKey(to);
      if (!g?.externalId) throw new Error(`group ${to.slice(GROUP_PREFIX.length)} has no WhatsApp group id yet`);
      base = { messaging_product: 'whatsapp', recipient_type: 'group', to: g.externalId };
      // No buttons/lists in groups: spell the choices out; members answer with "@octo <option>".
      if (msg.kind === 'buttons' || msg.kind === 'list') {
        const opts = msg.kind === 'buttons' ? msg.buttons.map((b) => b.title) : msg.sections.flatMap((x) => x.rows.map((r) => r.title));
        msg = { kind: 'text', text: `${msg.text}\n\n_Options:_ ${opts.join(' · ')}\n_(Reply: @octo ${opts[0]?.toLowerCase() ?? ''})_` };
      }
    }
    let payload: any;
    switch (msg.kind) {
      case 'text':
        payload = { ...base, type: 'text', text: { body: msg.text, preview_url: false } };
        break;
      case 'buttons':
        payload = {
          ...base,
          type: 'interactive',
          interactive: {
            type: 'button',
            ...(msg.headerMediaId ? { header: { type: 'image', image: { id: await this.waMediaId(msg.headerMediaId) } } } : {}),
            body: { text: msg.text.slice(0, 1024) },
            ...(msg.footer ? { footer: { text: msg.footer.slice(0, 60) } } : {}),
            action: { buttons: msg.buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
          },
        };
        break;
      case 'list':
        payload = {
          ...base,
          type: 'interactive',
          interactive: {
            type: 'list',
            body: { text: msg.text.slice(0, 4096) },
            ...(msg.footer ? { footer: { text: msg.footer } } : {}),
            action: {
              button: msg.buttonLabel.slice(0, 20),
              sections: msg.sections.map((s) => ({
                title: s.title.slice(0, 24),
                rows: s.rows.slice(0, 10).map((r) => ({ id: r.id, title: r.title.slice(0, 24), description: r.description?.slice(0, 72) })),
              })),
            },
          },
        };
        break;
      case 'image':
        payload = { ...base, type: 'image', image: { id: await this.waMediaId(msg.mediaId), caption: msg.caption } };
        break;
      case 'document':
        payload = { ...base, type: 'document', document: { id: await this.waMediaId(msg.mediaId), filename: msg.filename, caption: msg.caption } };
        break;
      case 'template': {
        const problem = templateProblem(msg);
        if (problem) throw new Error(problem);
        const components: any[] = await this.templateHeader(msg);
        if (msg.params.length) components.push({ type: 'body', parameters: msg.params.map((p) => ({ type: 'text', text: templateParam(p) })) });
        components.push(...templateButtons(msg));
        payload = { ...base, type: 'template', template: { name: msg.name, language: { code: msg.language }, components } };
        break;
      }
    }
    const res = await this.graph(`${this.phoneId}/messages`, payload);
    return { externalId: res.messages?.[0]?.id };
  }

  /** Creates a WhatsApp group owned by the business. The group id arrives later by webhook. */
  async createGroup(subject: string, description?: string): Promise<{ requestId?: string; raw: any }> {
    if (!this.enabled) throw new Error('WhatsApp channel not configured');
    const raw = await this.graph(`${this.phoneId}/groups`, {
      messaging_product: 'whatsapp',
      subject: subject.slice(0, 128),
      ...(description ? { description: description.slice(0, 2048) } : {}),
      join_approval_mode: 'auto_approve',
    });
    return { requestId: raw.request_id ?? raw.id, raw };
  }

  async inviteLink(groupExternalId: string): Promise<string | null> {
    const json = await this.graph(`${groupExternalId}/invite_link`, null, 'GET');
    return json.invite_link ?? null;
  }

  /** group_lifecycle_update events in a webhook body. */
  /** Delivery receipts for what we sent: sent, delivered, read, or failed with Meta's error. */
  parseStatuses(body: any): DeliveryStatus[] {
    return parseStatuses(body);
  }

  parseGroupEvents(body: any): GroupEvent[] {
    const out: GroupEvent[] = [];
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== 'group_lifecycle_update') continue;
        for (const g of change.value?.groups ?? []) {
          out.push({
            type: g.type,
            groupId: g.group_id,
            requestId: g.request_id,
            subject: g.subject,
            inviteLink: g.invite_link,
            error: g.errors?.[0]?.message ?? g.errors?.[0]?.title,
          });
        }
      }
    }
    return out;
  }

  /** Downloads inbound media right away: Meta's media URLs expire within minutes. */
  private async download(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaRes = await fetch(this.url(mediaId), { headers: { Authorization: `Bearer ${this.token}` } });
    const meta: any = await metaRes.json();
    if (!metaRes.ok) throw new Error(`media meta ${metaRes.status}`);
    const fileRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${this.token}` } });
    return { buffer: Buffer.from(await fileRes.arrayBuffer()), mimeType: meta.mime_type };
  }

  /** Webhook payload → channel-agnostic InboundMessage[]. */
  async parseWebhook(body: any): Promise<InboundMessage[]> {
    const out: InboundMessage[] = [];
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value ?? {};
        const names = new Map<string, string>((value.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
        // An @-mention of the business shows up as "@<its number>" in the text.
        const botNumber = String(value.metadata?.display_phone_number ?? '').replace(/\D/g, '');
        const mention = botNumber ? new RegExp(`@\\+?${botNumber}\\b`, 'g') : null;
        for (const m of value.messages ?? []) {
          if (mention && m.text?.body) m.text.body = m.text.body.replace(mention, '@octo');
          const base: InboundMessage = {
            channel: 'whatsapp',
            externalId: m.id,
            from: m.from,
            profileName: names.get(m.from),
            timestamp: new Date(Number(m.timestamp) * 1000),
            type: 'unsupported',
            forwarded: !!m.context?.forwarded,
            ...(m.group_id ? { group: { externalId: m.group_id } } : {}),
          };
          try {
            switch (m.type) {
              case 'text':
                out.push({ ...base, type: 'text', text: m.text?.body });
                break;
              case 'image':
              case 'audio':
              case 'document': {
                const media = await this.download(m[m.type].id);
                out.push({ ...base, type: m.type, text: m[m.type].caption, media: { ...media, filename: m.document?.filename } });
                break;
              }
              case 'interactive': {
                const r = m.interactive.button_reply ?? m.interactive.list_reply;
                out.push({ ...base, type: 'interactive', interactive: { id: r.id, title: r.title } });
                break;
              }
              case 'button': // quick-reply on a template
                out.push({ ...base, type: 'interactive', interactive: { id: m.button.payload, title: m.button.text } });
                break;
              case 'contacts': {
                const contacts = (m.contacts ?? [])
                  .map((c: any) => ({
                    name: c.name?.formatted_name ?? c.name?.first_name ?? '',
                    phone: String(c.phones?.find((p: any) => p.wa_id)?.wa_id ?? c.phones?.[0]?.phone ?? '').replace(/\D/g, ''),
                  }))
                  .filter((c: any) => c.phone.length >= 10);
                out.push({ ...base, type: 'contacts', contacts, text: contacts.map((c: any) => `📇 ${c.name} ${c.phone}`).join('\n') });
                break;
              }
              case 'location':
                out.push({ ...base, type: 'location', location: { latitude: m.location.latitude, longitude: m.location.longitude } });
                break;
              default:
                // Video, sticker, view-once, or "unsupported" (some forwarded albums): say so instead of going quiet.
                this.log.warn(`webhook message ${m.id}: type ${m.type}${m.errors ? ` ${JSON.stringify(m.errors)}` : ''}`);
                out.push({ ...base, unsupportedKind: String(m.type ?? 'unsupported') });
            }
          } catch (e) {
            this.log.error(`webhook message ${m.id}: ${e.message}`);
            // A photo whose download failed must not vanish: the sender is asked to send it again.
            if (['image', 'audio', 'document'].includes(m.type)) out.push({ ...base, unsupportedKind: 'download_failed', text: m[m.type]?.caption });
          }
        }
      }
    }
    return out;
  }
}

/** Button components of a template send: the Copy code button of an authentication template, or quick replies. */
export function templateButtons(msg: Pick<TemplateMessage, 'buttons' | 'copyCode'>): any[] {
  if (msg.copyCode) return [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: msg.copyCode }] }];
  return (msg.buttons ?? []).map((b, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: b.id }] }));
}

/** Meta rejects template params with newlines, tabs or 4+ spaces in a row. */
export function templateParam(p: string) {
  return (p || '-')
    .replace(/[\t]/g, ' ')
    .replace(/\s*\n+\s*/g, ' · ')
    .replace(/ {4,}/g, '   ')
    .slice(0, 1000);
}

export interface DeliveryStatus {
  /** wamid of the message we sent. */
  id: string;
  status: string;
  to: string;
  /** Meta's errors on a failed send: code and title (e.g. 131042 "Business eligibility payment issue"). */
  errors: { code: number | null; title: string; detail: string | null }[];
  /** Pricing category of the conversation (utility, marketing, service…), when Meta says. */
  category: string | null;
}

export function parseStatuses(body: any): DeliveryStatus[] {
  const out: DeliveryStatus[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const st of change.value?.statuses ?? []) {
        out.push({
          id: String(st.id ?? ''),
          status: String(st.status ?? 'unknown'),
          to: String(st.recipient_id ?? ''),
          errors: (st.errors ?? []).map((e: any) => ({
            code: e.code ?? null,
            title: String(e.title ?? e.message ?? 'error'),
            detail: e.error_data?.details ?? null,
          })),
          category: st.pricing?.category ?? st.conversation?.origin?.type ?? null,
        });
      }
    }
  }
  return out;
}
