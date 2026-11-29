import { bubblesRoute } from '../../../../lib/server/bubbles-routes';
export const runtime = 'nodejs';
export const maxDuration = 30;
export const POST = (req) => bubblesRoute(req, 'owner-chat');
