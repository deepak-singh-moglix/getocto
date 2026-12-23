import { Types } from 'mongoose';
import { Wire } from '../common/wire';
import { Company, Site, User, WageLine, WageSheet } from '../schemas';
import { WageSheetView } from '@octo/shared';
import { Lang } from '../common/i18n';
import { SheetStatus } from './wages';

export interface Sheet {
  site: SiteRef;
  week: Week;
  lines: WageLine[];
  status: SheetStatus;
  /** The week is not over yet: figures can still change. */
  running: boolean;
  saved: WageSheet | null;
}

type Week = { from: string; to: string };

/** A note sent with the sheet: fixed text, or written in the reader's language. */
export type SheetNote = string | ((lang: Lang) => string);

type SiteRef = Pick<Site, '_id' | 'companyId' | 'name'>;

/**
 * Weekly hafta sheets: every worker on a site, days × rate − advances, approved by the owner and
 * paid in one go. Sheets are worked out live from haazri until approved; then the approved
 * figures are what gets paid.
 */
export abstract class WagesService {
  abstract wageDay(company: Pick<Company, 'settings'>): number;
  /** The week a date key falls in, for this company. */
  abstract week(
    company: Pick<Company, 'settings'>,
    dateKey?: string,
  ): {
    from: string;
    to: string;
  };
  /** The sheet for one site and week: the saved one if approved/paid, else worked out now. */
  abstract load(site: SiteRef, week: Week): Promise<Sheet>;
  /** Owner approves: the figures are saved and the site's supervisors are told to pay. */
  abstract approve(
    user: User,
    site: SiteRef,
    week: Week,
  ): Promise<
    | Sheet
    | {
        told: string[];
        site: SiteRef;
        week: Week;
        lines: WageLine[];
        status: SheetStatus;
        /** The week is not over yet: figures can still change. */
        running: boolean;
        saved: WageSheet | null;
      }
  >;
  /**
   * Pays every worker with something owed, in one ledger group (one Undo). A supervisor pays from
   * their site cash and only an approved sheet; the owner pays from their own pocket.
   */
  abstract pay(
    user: User,
    site: SiteRef,
    week: Week,
    /** Language of the error messages (the chat sender's); Hinglish by default. */
    lang?: Lang,
  ): Promise<
    | {
        sheet: Sheet;
        groupId: null;
        amount: number;
      }
    | {
        sheet: Sheet;
        groupId: string;
        amount: number;
      }
  >;
  /** WhatsApp the sheet to someone, with the buttons their role needs. */
  abstract send(to: User, sheet: Sheet, note: SheetNote, withButtons?: boolean): Promise<void>;
  /** Pay day: each site's sheet to the owner, for approval. */
  abstract sendDue(companyId: Types.ObjectId, anyDay?: boolean): Promise<number>;
  abstract setWageDay(user: User, day: number): Promise<string>;
  /** For the portal. */
  abstract view(sheet: Sheet, wageDay: number): Wire<WageSheetView>;
  /** A site the user can see, or 404. */
  abstract site(sites: Site[], siteId: string): Site;
}
