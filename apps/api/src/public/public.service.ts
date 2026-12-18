import type { Khata } from '@octo/shared';
import { Wire } from '../common/wire';

/** Pages opened from a WhatsApp link without a login; the signed token is the access. Implemented by PublicServiceImpl. */
export abstract class PublicService {
  /** A dealer's khata (account) page, or 404 if the link is expired or forged. */
  abstract khataPage(token: string): Promise<Wire<Khata>>;
}
