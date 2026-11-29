import { bubblesRoute } from '../../../../lib/server/bubbles-routes';
export const dynamic = 'force-dynamic';
export const GET = (req) => bubblesRoute(req, 'public-status');
