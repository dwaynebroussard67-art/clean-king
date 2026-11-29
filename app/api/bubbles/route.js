import { bubblesRoute } from '../../../lib/server/bubbles-routes';
export const runtime = 'nodejs';
export const POST = (req) => bubblesRoute(req, 'public-chat');
