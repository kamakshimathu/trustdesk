import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export interface DemoAuth {
  token: string;
  actorId: string;
}

function hash(value: string) {
  return createHash('sha256').update(value).digest();
}

export function requireDemoActor({ token, actorId }: DemoAuth): RequestHandler {
  const expected = hash(token);
  return (req, res, next) => {
    const headers = req.headersDistinct.authorization;
    const credential =
      headers?.length === 1 &&
      /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(headers[0]);
    if (!credential || !timingSafeEqual(hash(credential[1]), expected)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="TrustDesk"');
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'A valid bearer token is required.',
        },
      });
      return;
    }
    res.locals.actorId = actorId;
    next();
  };
}
