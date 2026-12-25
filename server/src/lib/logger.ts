import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import pc from 'picocolors';
import pino from 'pino';
import pretty from 'pino-pretty';
import { env } from './env';

// Two looks, chosen with LOG_FORMAT:
//   pretty  for people: one coloured line per request, then what was sent and answered,
//           and the full stack when the server itself failed. The default while developing.
//   json    for machines: one JSON object per line, for a log service. The default in production.
const isPretty = env.LOG_FORMAT === 'pretty';

export const logger = isPretty
  ? pino(
      { level: env.LOG_LEVEL },
      pretty({ colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname', sync: true }),
    )
  : pino({ level: env.LOG_LEVEL });

// ───────────── What is safe and useful to print ─────────────

/** Never printed: anything that would let a reader of the log sign in as someone. */
const SECRET_KEYS = new Set(['accessToken', 'refreshToken', 'idToken', 'identityToken', 'token', 'password', 'nonce']);
const MAX_STRING = 200;

/** A copy for the log: secrets hidden, long strings (photos, long text) cut short. */
function forLog(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, 60)}… (${value.length} characters)` : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6) return '…';
  if (Array.isArray(value)) {
    const shown = value.slice(0, 5).map(v => forLog(v, depth + 1));
    return value.length > 5 ? [...shown, `… ${value.length - 5} more`] : shown;
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.has(k) ? '[hidden]' : forLog(v, depth + 1)]),
  );
}

function compact(value: unknown): string {
  const text = JSON.stringify(forLog(value));
  return text.length > env.LOG_BODY_MAX ? `${text.slice(0, env.LOG_BODY_MAX)}… (${text.length} characters)` : text;
}

const hasContent = (body: unknown) =>
  body !== undefined && body !== null && !(typeof body === 'object' && Object.keys(body).length === 0);

// ───────────── One entry per request ─────────────

const METHOD_COLOR: Record<string, (s: string) => string> = {
  GET: pc.cyan,
  POST: pc.green,
  PUT: pc.yellow,
  PATCH: pc.yellow,
  DELETE: pc.red,
};

function statusColor(status: number): (s: string) => string {
  if (status >= 500) return s => pc.bgRed(pc.white(pc.bold(` ${s} `)));
  if (status >= 400) return s => pc.yellow(pc.bold(s));
  if (status >= 300) return pc.cyan;
  return s => pc.green(pc.bold(s));
}

function prettyEntry(req: Request, res: Response, ms: number, error: unknown): string {
  const status = res.statusCode;
  const method = (METHOD_COLOR[req.method] ?? pc.white)(pc.bold(req.method.padEnd(6)));
  const who = req.user ? pc.dim(` user ${req.user.id.slice(0, 8)}`) : '';
  const lines = [`${method} ${req.originalUrl} ${statusColor(status)(String(status))} ${pc.dim(`${ms}ms`)}${who}`];

  if (env.LOG_BODIES) {
    if (hasContent(req.body)) lines.push(`${pc.dim('  sent     ')}${pc.dim(compact(req.body))}`);
    if (hasContent(res.locals.body)) {
      const body = compact(res.locals.body);
      lines.push(`${pc.dim('  answered ')}${status >= 400 ? pc.yellow(body) : body}`);
    }
  }
  // Our own failure: where it happened, in full.
  if (status >= 500 && error instanceof Error) {
    lines.push(pc.red(`  ${error.stack ?? error.message}`.replace(/\n/g, '\n  ')));
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error) lines.push(pc.red(`  caused by: ${cause.stack ?? cause.message}`.replace(/\n/g, '\n  ')));
  }
  return lines.join('\n');
}

/**
 * Logs each request once, when its answer has been sent: what was asked, the status, how
 * long it took, and (while developing) what was sent and answered. A request the server
 * failed on (5xx) also gets the error's full stack; errorHandler leaves it in res.locals.
 */
export function httpLogger(req: Request, res: Response, next: NextFunction) {
  const id = (req.headers['x-request-id'] as string | undefined) || randomUUID();
  req.id = id;
  res.setHeader('x-request-id', id);

  const started = process.hrtime.bigint();
  const json = res.json.bind(res);
  res.json = body => {
    res.locals.body = body;
    return json(body);
  };

  res.on('finish', () => {
    // Health checks arrive every few seconds from the host; they would drown everything else.
    if (req.originalUrl.startsWith('/health')) return;

    const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    const status = res.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    const error: unknown = res.locals.error;

    if (isPretty) {
      logger[level](prettyEntry(req, res, ms, error));
      return;
    }
    logger[level](
      {
        requestId: id,
        method: req.method,
        url: req.originalUrl,
        status,
        ms,
        userId: req.user?.id,
        ...(env.LOG_BODIES && { sent: forLog(req.body), answered: forLog(res.locals.body) }),
        ...(status >= 500 && error instanceof Error && { err: error }),
      },
      `${req.method} ${req.originalUrl} ${status}`,
    );
  });

  next();
}
