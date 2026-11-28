import { jobAuthorized } from './job-auth.mjs';
import { notificationWorkerStatus } from '../notifications.mjs';
const reply=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export function createNotificationHandler({getSecret,processNotifications,checkHealth}) {
  return async function handle(request) {
    if(!jobAuthorized(request,getSecret())) return reply({error:'Unauthorized'},401);
    try {
      const result=await processNotifications(5), health=await checkHealth();
      return reply({...result,health},notificationWorkerStatus(result,health));
    } catch {return reply({error:'Worker unavailable'},503)}
  };
}
