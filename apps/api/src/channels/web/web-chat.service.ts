import type { MessageEvent } from '@nestjs/common';
import type { ChatList, ChatMessage, GroupCreated, SendResult } from '@octo/shared';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import type { Session } from '../../auth/auth.service';
import { Wire } from '../../common/wire';
import type { Media } from '../../schemas';

/** What the web chat sends with a message (multipart form fields). */
export type WebMessageForm = Record<string, string>;

/**
 * The web chat (simulator and owner chat page). A user session can only send as, read, stream
 * and download for its own phone and the groups it is a member of; an admin session can read
 * any chat and stream everything. Implemented by WebChatServiceImpl.
 */
export abstract class WebChatService {
  /** The 1:1 chat with OCTO plus every group this phone is in. */
  abstract chats(s: Session): Promise<Wire<ChatList>>;
  /** Creates a group with OCTO in it. The creator must be a registered owner/engineer. */
  abstract createGroup(s: Session, body: { name?: string; siteId?: string; members?: string[] }): Promise<Wire<GroupCreated>>;
  abstract addMembers(s: Session, groupId: string, phones: string[]): Promise<{ members: string[] }>;
  abstract leave(s: Session, groupId: string): Promise<{ ok: true }>;
  /** A message typed (or a file, button tap, contact or location sent) in the web chat. */
  abstract send(s: Session, form: WebMessageForm, file?: Express.Multer.File): Promise<Wire<SendResult>>;
  abstract history(s: Session, phone?: string, conv?: string, limit?: string): Promise<Wire<ChatMessage[]>>;
  /** Live messages, typing and data-changed events this session may see, with a ping every 25 s. */
  abstract stream(s: Session): Observable<MessageEvent>;
  /** A photo, voice note or document, if this session may see it; else 404. */
  abstract media(s: Session, id: string): Promise<Media>;
  /** Streams a file's bytes into the response. */
  abstract writeMedia(m: Media, res: Response): Promise<void>;
}
