import { and, eq } from 'drizzle-orm';
import { getDb } from '../../../db';
import { ensureGoalPlans } from '../../../db/goal-plans';
import { goalPlans, goals } from '../../../db/schema';
import { requireAppAccess } from '../../../lib/app-security';

type Entry={date:string;cents:number;settled?:boolean};
type SubPlan={source:string;destination:string;entries:Entry[]};
type Configuration={mode:'single'|'shared';owner:'Davide'|'Francesca'|'';shareDavideCents:number;plans:Record<string,SubPlan>};
function isPlan(p:unknown):p is SubPlan {
  if (!p || typeof p!=='object') return false;
  const x=p as SubPlan;
  return typeof x.source==='string' && typeof x.destination==='string' && x.source.length<=100 && x.destination.length<=100 && (!x.source || x.source!==x.destination) && Array.isArray(x.entries) && x.entries.length<=360 && x.entries.every(e=>typeof e.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && Number.isSafeInteger(e.cents) && e.cents>=0 && (e.settled===undefined || typeof e.settled==='boolean'));
}
export async function GET(request: Request) {
  const denied=await requireAppAccess(request);if(denied)return denied;
  try {const db=await getDb();await ensureGoalPlans(db);const plans=await db.select().from(goalPlans);return Response.json({plans:plans.map(p=>({...p,entries:JSON.parse(p.entries)}))});}
  catch{return Response.json({error:'Impossibile caricare i piani'},{status:500});}
}
export async function PUT(request: Request) {
  const denied=await requireAppAccess(request);if(denied)return denied;
  try {
    const p=await request.json() as {goalId:number;configuration:Configuration;updatedAt:string|null};
    const db=await getDb();await ensureGoalPlans(db);
    const [goal]=await db.select().from(goals).where(eq(goals.id,p.goalId));
    const c=p.configuration;
    if (!goal || !c || !['single','shared'].includes(c.mode) || !['','Davide','Francesca'].includes(c.owner) || !Number.isSafeInteger(c.shareDavideCents) || c.shareDavideCents<0 || c.shareDavideCents>goal.targetCents || !c.plans || Object.keys(c.plans).some(k=>!['single','Davide','Francesca'].includes(k) || !isPlan(c.plans[k]))) return Response.json({error:'Piano non valido'}, {status:400});
    const [old]=await db.select().from(goalPlans).where(eq(goalPlans.goalId,p.goalId));
    if ((old?.updatedAt??null)!==(p.updatedAt??null)) return Response.json({error:'Il piano è stato modificato da un altro dispositivo. Ricarica la pagina prima di salvare.'},{status:409});
    const row={goalId:p.goalId,source:'',destination:'',entries:JSON.stringify(c),updatedAt:new Date().toISOString()+'-'+crypto.randomUUID()};
    const result=old ? await db.update(goalPlans).set(row).where(and(eq(goalPlans.goalId,p.goalId),eq(goalPlans.updatedAt,old.updatedAt))).returning() : await db.insert(goalPlans).values(row).onConflictDoNothing().returning();
    if (!result.length) return Response.json({error:'Il piano è stato modificato da un altro dispositivo. Ricarica la pagina prima di salvare.'},{status:409});
    return Response.json({plan:{...row,entries:c}});
  } catch{return Response.json({error:'Impossibile salvare il piano'},{status:500});}
}
