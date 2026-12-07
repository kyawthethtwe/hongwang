import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { QUEUES, type JwtPayload } from '@hongwang/shared';
import { getQueueToken } from '@nestjs/bullmq';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Queue } from 'bullmq';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { defineAbilityFor } from '../authz/ability';
import { extractAccessToken } from '../common/auth';
import { crossSiteProblem } from '../common/csrf';
import type { Env } from '../config/env';
import { SessionsService } from '../modules/users/sessions.service';

export const QUEUE_BOARD_PATH = '/api/admin/queues';

/** Bull Board for admins (M3). Plain Express, so it checks the session and CASL itself. */
export function mountQueueBoard(app: NestExpressApplication, env: Env) {
  const board = new ExpressAdapter().setBasePath(QUEUE_BOARD_PATH);
  createBullBoard({
    queues: Object.values(QUEUES).map((name) => new BullMQAdapter(app.get<Queue>(getQueueToken(name), { strict: false }))),
    serverAdapter: board,
    options: { uiConfig: { boardTitle: 'Hongwang queues' } },
  });
  const jwt = app.get(JwtService, { strict: false });
  const sessions = app.get(SessionsService, { strict: false });

  const adminsOnly = async (req: Request, res: Response, next: NextFunction) => {
    if (crossSiteProblem(req, env.WEB_ORIGIN)) return void res.status(403).send('Cross-site request refused');
    const token = extractAccessToken(req);
    const payload = token ? await jwt.verifyAsync<JwtPayload>(token, { secret: env.JWT_ACCESS_SECRET }).catch(() => null) : null;
    const session = payload ? await sessions.findActive(payload.sid, payload.sub) : null;
    if (!payload || !session) {
      // The page bounces through the web app, which refreshes the session and sends the admin back.
      const isPage = req.method === 'GET' && !/^\/(api|static)\//.test(req.path);
      return void (isPage ? res.redirect(302, `${env.WEB_ORIGIN.replace(/\/$/, '')}/admin/queues`) : res.status(401).json({ message: 'Please sign in' }));
    }
    if (!defineAbilityFor({ id: payload.sub, role: session.role, sessionId: payload.sid }).can('manage', 'Queue')) {
      return void res.status(403).send('Admins only');
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  };

  // The board's own page needs scripts, styles and fonts; the rest of the API keeps its strict CSP.
  const boardCsp = helmet.contentSecurityPolicy({
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'none'"],
    },
  });

  app.use(QUEUE_BOARD_PATH, adminsOnly, boardCsp, board.getRouter());
}
