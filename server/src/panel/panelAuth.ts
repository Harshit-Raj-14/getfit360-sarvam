import { NextFunction, Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { db } from '../db/client';
import { panelAudit, panelSettings, panelUsers } from '../db/schema';
import { env } from '../lib/env';
import { properties } from '../lib/properties';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

// Sign-in and access rules of the control panel. It has its own users (cp_users), apart
// from the app's: a person gets in only with a Google account whose address already has an
// active row here. Signing in never creates anyone; the first owners come from a migration
// and everyone after that is added by an owner, in the panel.

// ───────────── roles ─────────────

export const PANEL_ROLES = ['owner', 'admin', 'editor', 'support', 'viewer'] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

export const PERMISSIONS = [
  'accounts.view', // see app users and what they have done
  'accounts.edit', // correct a profile, suspend, reactivate
  'catalogue.view',
  'catalogue.edit', // add, change, delete and import products
  'picks.edit', // schedule the meal and product of the day
  'features.edit', // switch parts of the app on and off
  'settings.edit', // change the server's system properties (AI providers, models, limits)
  'audit.view', // see what was done in the panel
  'team.manage', // add panel users and set their roles
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL_BUT_TEAM = PERMISSIONS.filter(p => p !== 'team.manage');

export const ROLE_PERMISSIONS: Record<PanelRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: ALL_BUT_TEAM,
  editor: ['catalogue.view', 'catalogue.edit', 'picks.edit'],
  support: ['accounts.view', 'accounts.edit', 'catalogue.view'],
  viewer: ['accounts.view', 'catalogue.view'],
};

export type PanelUser = typeof panelUsers.$inferSelect;

const isRole = (role: string): role is PanelRole => (PANEL_ROLES as readonly string[]).includes(role);
const permissionsOf = (user: PanelUser) => (isRole(user.role) ? ROLE_PERMISSIONS[user.role] : []);

/** What the panel's pages are told about the signed-in person. */
export const describe = (user: PanelUser) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  permissions: permissionsOf(user),
});

// ───────────── audit ─────────────

interface AuditEntry {
  user?: PanelUser | null;
  /** Used when there is no panel user, e.g. a refused sign-in. */
  actor?: string | null;
  action: string;
  target?: string | null;
  detail?: Record<string, unknown>;
  ip?: string | null;
}

/** Never lets a failed write to the log break the action it describes. */
export async function audit(entry: AuditEntry) {
  try {
    await db.insert(panelAudit).values({
      panelUserId: entry.user?.id ?? null,
      actor: entry.user?.email ?? entry.actor ?? null,
      action: entry.action,
      target: entry.target ?? null,
      detail: entry.detail,
      ip: entry.ip ?? null,
    });
  } catch (err) {
    logger.error({ err, action: entry.action }, 'Panel audit entry could not be saved');
  }
}

export function listAudit(limit: number, offset: number) {
  return db.select().from(panelAudit).orderBy(desc(panelAudit.createdAt)).limit(limit).offset(offset);
}

// ───────────── sign-in ─────────────

const ISSUER = 'getfit360';
const AUDIENCE = 'getfit360-panel'; // not the app's audience: an app token is no good here, and the reverse
const ALG = 'HS256';
const secret = new TextEncoder().encode(env.AUTH_JWT_SECRET);

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** The Google web client ID the sign-in page uses; null when Google is not set up. */
export const panelGoogleClientId = (): string | null => env.PANEL_GOOGLE_CLIENT_ID ?? env.GOOGLE_CLIENT_IDS[0] ?? null;

const ORG_CODE_KEY = 'org_code';

/** The organisation word the sign-in page asks for. Null when it has not been set: then nobody gets past it. */
export async function getOrgCode(): Promise<string | null> {
  const [row] = await db.select({ value: panelSettings.value }).from(panelSettings).where(eq(panelSettings.key, ORG_CODE_KEY)).limit(1);
  return row?.value ?? null;
}

export async function setOrgCode(value: string) {
  await db
    .insert(panelSettings)
    .values({ key: ORG_CODE_KEY, value })
    .onConflictDoUpdate({ target: panelSettings.key, set: { value, updatedAt: new Date() } });
}

export async function orgMatches(org: string): Promise<boolean> {
  const code = await getOrgCode();
  return !!code && org.trim().toLowerCase() === code.toLowerCase();
}

// One answer for every way a sign-in can fail, so the page says nothing about which part was wrong.
const refused = () => new AppError(401, 'SIGN_IN_FAILED', 'Sign-in failed. Check your details and try again');

async function tokenFor(user: PanelUser) {
  const expiresAt = Math.floor(Date.now() / 1000) + Math.round((await properties()).PANEL_SESSION_HOURS * 3600);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: ALG })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(secret);
  return { token, expiresAt, user: describe(user) };
}

/**
 * Signs a person in with a Google ID token. They must have typed the right organisation,
 * Google must vouch for the email, and the email must belong to an active panel user.
 */
export async function signInWithGoogle(org: string, idToken: string, ip: string | null) {
  const clientId = panelGoogleClientId();
  if (!clientId || !(await orgMatches(org))) throw refused();

  let email = '';
  let sub = '';
  let name: string | null = null;
  try {
    const { payload } = await jwtVerify(idToken, googleKeys, { issuer: GOOGLE_ISSUERS, audience: clientId });
    if (payload.email_verified === true && typeof payload.email === 'string' && payload.sub) {
      email = payload.email.trim().toLowerCase();
      sub = payload.sub;
      name = typeof payload.name === 'string' ? payload.name : null;
    }
  } catch (err) {
    logger.info({ reason: (err as Error).message }, 'Panel: Google ID token rejected');
  }
  if (!email) throw refused();

  // Signing in never adds anyone: the address must already be on the team.
  let [user] = await db.select().from(panelUsers).where(eq(panelUsers.email, email)).limit(1);
  // Unknown, switched off, or a different Google account that now holds the same address.
  if (!user || !user.isActive || (user.googleSub && user.googleSub !== sub)) {
    await audit({ actor: email, action: 'login_refused', target: email, ip });
    throw refused();
  }

  [user] = await db
    .update(panelUsers)
    .set({ googleSub: sub, name: user.name ?? name, lastLoginAt: new Date() })
    .where(eq(panelUsers.id, user.id))
    .returning();
  await audit({ user, action: 'login', ip });
  return tokenFor(user);
}

const DECOY_DELAY_MS = 700;

/**
 * The username and password box on the sign-in page is a decoy: no password exists, so
 * this always refuses, after a pause, and notes the attempt (never the password).
 */
export async function decoyPasswordSignIn(username: string, ip: string | null): Promise<never> {
  await new Promise(resolve => setTimeout(resolve, DECOY_DELAY_MS));
  await audit({ actor: username.slice(0, 100), action: 'decoy_login_attempt', ip });
  throw refused();
}

// ───────────── guarding routes ─────────────

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      panelUser?: PanelUser;
    }
  }
}

/** Reads the panel token and loads its user fresh, so switching someone off works at once. */
export async function requirePanelUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  let id: string | undefined;
  try {
    const { payload } = await jwtVerify(header.slice('Bearer '.length).trim(), secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: [ALG] });
    id = payload.sub;
  } catch {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  }
  const [user] = id ? await db.select().from(panelUsers).where(eq(panelUsers.id, id)).limit(1) : [];
  if (!user || !user.isActive) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  req.panelUser = user;
  next();
}

export function panelUser(req: Request): PanelUser {
  if (!req.panelUser) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return req.panelUser;
}

/** Lets the request through only if the signed-in person's role includes the permission. */
export function can(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!permissionsOf(panelUser(req)).includes(permission)) {
      throw new AppError(403, 'FORBIDDEN', 'Your role does not allow this');
    }
    next();
  };
}
