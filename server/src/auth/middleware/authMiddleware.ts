import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../lib/errors';
import { AccountState, canReactivate, isSuspended } from '../../lib/userStatus';
import { sessionAndAccountState } from '../services/accountService';
import { AuthUser, verifyAccessToken } from '../services/jwtService';

interface Options {
  /** Let suspended accounts through (reactivate, logout). */
  allowSuspended?: boolean;
}

export function requireAuth(options: Options = {}) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Missing access token');
    }

    const token = header.slice('Bearer '.length).trim();
    const user = await verifyAccessToken(token);
    // The token is still within its lifetime, but its session may have been ended since
    // (sign-out, here or from another device).
    // Asked for together: both are on every request, read in one trip to the database.
    const { live, state } = await sessionAndAccountState(user.sessionId, user.id);
    if (!live) {
      throw new AppError(401, 'SESSION_ENDED', 'You have been signed out. Sign in again');
    }

    if (isSuspended(state) && !options.allowSuspended) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended', {
        canReactivate: canReactivate(state),
      });
    }

    req.user = user;
    req.accountState = state;
    next();
  };
}

export interface AuthContext {
  user: AuthUser;
  accountState: AccountState;
}

/** Typed access to what requireAuth attached to the request. */
export function authContext(req: Request): AuthContext {
  if (!req.user || !req.accountState) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Missing access token');
  }
  return { user: req.user, accountState: req.accountState };
}
