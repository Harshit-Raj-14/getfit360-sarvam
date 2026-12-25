import type { AuthUser } from '../auth/services/jwtService';
import type { AccountState } from '../lib/userStatus';

declare global {
  namespace Express {
    interface Request {
      /** Set by the request logger; also sent back as the x-request-id header. */
      id?: string;
      user?: AuthUser;
      accountState?: AccountState;
    }
  }
}

export {};
