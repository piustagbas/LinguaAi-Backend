import express, { NextFunction, Request, Response } from 'express';
import { PUBLIC_DIR } from './config';
import burnerRoutes from './routes';

/**
 * The dashboard loads Tailwind from its Play CDN, which the app-wide Helmet
 * policy blocks. This relaxes CSP for /burner pages only.
 */
function dashboardCsp(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data:",
      "connect-src 'self'",
    ].join('; '),
  );
  next();
}

/** Mounts the API at /api/burner and the dashboard at /burner. */
export function mountBurner(app: express.Express): void {
  app.use('/api/burner', burnerRoutes);
  app.use('/burner', dashboardCsp, express.static(PUBLIC_DIR));
}

/**
 * Enabled by default outside production. On a deployed server it stays off
 * until you set BURNER_ENABLED=true, because the mock auth would let anyone
 * spend your Telnyx balance.
 */
export const isBurnerEnabled = (): boolean =>
  process.env.BURNER_ENABLED === 'true' || process.env.NODE_ENV !== 'production';
