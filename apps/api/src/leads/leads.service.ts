import type { Lead as LeadDto } from '@octo/shared';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';

/** What the website form and the admin pipeline can ask of leads. Implemented by LeadsServiceImpl. */
export abstract class LeadsService {
  /** A demo request from the website. `ip` is for the per-visitor rate limit. */
  abstract submit(body: Record<string, unknown>, ip: string): Promise<{ ok: true }>;
  abstract list(status?: string): Promise<Wire<LeadDto[]>>;
  /** A lead the team heard about some other way (a call, a referral). */
  abstract add(body: Record<string, unknown>, by: Session): Promise<Wire<LeadDto>>;
  abstract update(id: string, body: { status?: string; followUpAt?: string | null; note?: string }, by: Session): Promise<Wire<LeadDto>>;
  /** Log a note or a call on the lead's timeline. A call on a new lead moves it to Contacted. */
  abstract addActivity(id: string, body: { kind?: string; text?: string }, by: Session): Promise<Wire<LeadDto>>;
  /** Mark the lead Won and link it to the customer company it became. */
  abstract convert(id: string, companyId: string | undefined, by: Session): Promise<Wire<LeadDto>>;
}
