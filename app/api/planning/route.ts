import { desc, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { budgets, deadlines, goalContributions, goals, settings } from "../../../db/schema";
import { requireAppAccess } from "../../../lib/app-security";
import { ensureGoalPlans } from "../../../db/goal-plans";
import { goalPlans } from "../../../db/schema";

export async function GET(request: Request) {
  try {
    const denied = await requireAppAccess(request);
    if (denied) return denied;
    const db = await getDb();
    const [budgetRows, goalRows, contributionRows, deadlineRows] = await Promise.all([
      db.select().from(budgets).orderBy(desc(budgets.month), budgets.category),
      db.select().from(goals).orderBy(desc(goals.id)),
      db.select().from(goalContributions).orderBy(desc(goalContributions.date), desc(goalContributions.id)),
      db.select().from(deadlines).orderBy(deadlines.date, deadlines.id),
    ]);
    return Response.json({
      budgets: budgetRows.map((row) => ({ ...row, limit: row.limitCents / 100 })),
      goals: goalRows.map((row) => ({ ...row, target: row.targetCents / 100 })),
      contributions: contributionRows.map((row) => ({ ...row, amount: row.amountCents / 100 })),
      deadlines: deadlineRows,
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Errore inatteso" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const denied = await requireAppAccess(request);
    if (denied) return denied;
    const payload = (await request.json()) as Record<string, unknown>;
    const action = String(payload.action ?? "");
    const db = await getDb();
    if (action === "budget") {
      const month = String(payload.month ?? ""); const category = String(payload.category ?? "").trim(); const limit = Number(payload.limit);
      if (!/^\d{4}-\d{2}$/.test(month) || !category || !Number.isFinite(limit) || limit <= 0) return Response.json({ error: "Budget non valido" }, { status: 400 });
      const [row] = await db.insert(budgets).values({ month, category, limitCents: Math.round(limit * 100) }).returning();
      return Response.json({ item: { ...row, limit: row.limitCents / 100 } }, { status: 201 });
    }
    if (action === "goal") {
      const name = String(payload.name ?? "").trim(); const target = Number(payload.target);
      if (!name || !Number.isFinite(target) || target <= 0) return Response.json({ error: "Obiettivo non valido" }, { status: 400 });
      const mode = payload.goalMode === "shared" ? "shared" : "single";
      const owner = mode === "single" && (payload.goalOwner === "Davide" || payload.goalOwner === "Francesca") ? String(payload.goalOwner) : "";
      const targetCents = Math.round(target * 100);
      if (!Number.isSafeInteger(targetCents) || (mode === "single" && !owner)) return Response.json({error:"Scegli a chi appartiene l’obiettivo"},{status:400});
      await ensureGoalPlans(db);
      const config = JSON.stringify({mode,owner,shareDavideCents:Math.floor(targetCents/2),plans:{}});
      const results = await db.$client.batch([
        db.$client.prepare("INSERT INTO goals (name,target_cents) VALUES (?,?)").bind(name,targetCents),
        db.$client.prepare("INSERT INTO goal_plans (goal_id,source,destination,entries,updated_at) VALUES (last_insert_rowid(),'','',?,?)").bind(config,new Date().toISOString()+'-'+crypto.randomUUID()),
      ]);
      const [row] = await db.select().from(goals).where(eq(goals.id,Number(results[0].meta.last_row_id)));
      return Response.json({ item: { ...row, target: row.targetCents / 100 } }, { status: 201 });
    }
    if (action === "contribution-with-movement") {
      const goalId = Number(payload.goalId), source = String(payload.source ?? "").trim();
      const destination = String(payload.destination ?? "").trim(), date = String(payload.date ?? "");
      const cents = Math.round(Number(payload.amount) * 100);
      const [goal] = await db.select().from(goals).where(eq(goals.id,goalId));
      const [config] = await db.select().from(settings).limit(1);
      const accounts = JSON.parse(config?.commonAccounts ?? "[]") as string[];
      const personal = source === "Davide" || source === "Francesca";
      if (!goal || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isSafeInteger(cents) || cents <= 0 || (!personal && !accounts.includes(source)) || source === "Ticket Satispay" || (destination && (!accounts.includes(destination) || destination === source || destination === "Ticket Satispay"))) return Response.json({error:"Conto, data o importo non valido"}, {status:400});
      const client = db.$client, description = `Obiettivo · ${goal.name}`;
      const transferId = !personal && destination ? crypto.randomUUID() : null;
      const movementAccount = personal ? (destination || null) : source;
      const statements = [client.prepare("INSERT INTO movements (kind,description,category,amount_cents,person,common_account,goal_id,date,transfer_id) VALUES ('Spesa',?,?,?,?,?,?,?,?)").bind(description,transferId ? 'Trasferimento interno' : 'Risparmio',cents,personal ? source : 'Comune',movementAccount,goalId,date,transferId),
        client.prepare("INSERT INTO goal_contributions (goal_id,source,amount_cents,date,source_movement_id) VALUES (?,?,?,?,last_insert_rowid())").bind(goalId,source,cents,date)];
      if (personal && destination) statements.push(client.prepare("INSERT INTO common_account_transactions (account,direction,description,category,amount_cents,date,source_movement_id) VALUES (?,'Entrata',?,'Versamento',?,?,(SELECT source_movement_id FROM goal_contributions WHERE id=last_insert_rowid()))").bind(destination,`Versamento da ${source}`,cents,date));
      if (!personal) statements.push(client.prepare("INSERT INTO common_account_transactions (account,direction,description,category,amount_cents,date,source_movement_id,transfer_id) VALUES (?,'Spesa',?,?,?,?,(SELECT source_movement_id FROM goal_contributions WHERE id=last_insert_rowid()),?)").bind(source,description,transferId ? 'Trasferimento interno' : 'Risparmio',cents,date,transferId));
      if (transferId) {
        statements.push(client.prepare("INSERT INTO movements (kind,description,category,amount_cents,person,common_account,date,transfer_id) VALUES ('Entrata',?,'Trasferimento interno',?,'Comune',?,?,?)").bind(description,cents,destination,date,transferId));
        statements.push(client.prepare("INSERT INTO common_account_transactions (account,direction,description,category,amount_cents,date,source_movement_id,transfer_id) VALUES (?,'Entrata',?,'Trasferimento interno',?,?,last_insert_rowid(),?)").bind(destination,description,cents,date,transferId));
      }
      const results = await client.batch(statements);
      const movementId = Number(results[0].meta.last_row_id);
      const [item] = await db.select().from(goalContributions).where(eq(goalContributions.sourceMovementId,movementId));
      return Response.json({item:{...item,amount:item.amountCents/100}}, {status:201});
    }
    if (action === "contribution") {
      const goalId = Number(payload.goalId); const source = String(payload.source ?? "").trim(); const amount = Number(payload.amount); const date = String(payload.date ?? "");
      if (!Number.isInteger(goalId) || !source || !date || !Number.isFinite(amount) || amount <= 0) return Response.json({ error: "Versamento non valido" }, { status: 400 });
      const [row] = await db.insert(goalContributions).values({ goalId, source, amountCents: Math.round(amount * 100), date }).returning();
      return Response.json({ item: { ...row, amount: row.amountCents / 100 } }, { status: 201 });
    }
    if (action === "deadline") {
      const title = String(payload.title ?? "").trim(); const date = String(payload.date ?? ""); const reminderDays = Number(payload.reminderDays); const note = String(payload.note ?? "").trim(); const recurrence = payload.recurrence === "monthly" || payload.recurrence === "yearly" ? payload.recurrence : "none"; const person = ["Davide", "Francesca", "Comune"].includes(String(payload.person)) ? String(payload.person) as "Davide" | "Francesca" | "Comune" : "Comune";
      if (!title || !date || ![1, 2, 7].includes(reminderDays)) return Response.json({ error: "Scadenza non valida" }, { status: 400 });
      const [row] = await db.insert(deadlines).values({ title, date, reminderDays, note, recurrence, person }).returning();
      return Response.json({ item: row }, { status: 201 });
    }
    return Response.json({ error: "Azione non valida" }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Errore inatteso" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const denied = await requireAppAccess(request);
    if (denied) return denied;
    const url = new URL(request.url); const type = url.searchParams.get("type"); const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Elemento non valido" }, { status: 400 });
    const db = await getDb();
    if (type === "budget") await db.delete(budgets).where(eq(budgets.id, id));
    else if (type === "goal") { await ensureGoalPlans(db); await db.delete(goalPlans).where(eq(goalPlans.goalId,id)); await db.delete(goalContributions).where(eq(goalContributions.goalId, id)); await db.delete(goals).where(eq(goals.id, id)); }
    else if (type === "contribution") await db.delete(goalContributions).where(eq(goalContributions.id, id));
    else if (type === "deadline") await db.delete(deadlines).where(eq(deadlines.id, id));
    else return Response.json({ error: "Tipo non valido" }, { status: 400 });
    return Response.json({ deletedId: id });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Errore inatteso" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const denied = await requireAppAccess(request); if (denied) return denied;
    const payload = await request.json() as { action?: string; id?: number; amount?: number; source?: string; completed?: boolean; name?: string; target?: number; title?: string; date?: string; reminderDays?: number; note?: string; recurrence?: "none" | "monthly" | "yearly"; person?: string; month?: string; category?: string; limit?: number };
    const id = Number(payload.id); if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Aggiornamento non valido" }, { status: 400 });
    const db = await getDb();
    if (payload.action === "contribution") {
      const [old] = await db.select().from(goalContributions).where(eq(goalContributions.id,id));
      const amount=Number(payload.amount), source=payload.source?.trim() ?? "";
      if (!old || old.sourceMovementId || !source || !payload.date || !Number.isFinite(amount) || amount<=0) return Response.json({error:"Quota non modificabile qui"},{status:400});
      const [item] = await db.update(goalContributions).set({source,date:payload.date,amountCents:Math.round(amount*100)}).where(eq(goalContributions.id,id)).returning();
      return Response.json({item:{...item,amount:item.amountCents/100}});
    }
    if (payload.action === "deadline-completed") { const [current] = await db.select().from(deadlines).where(eq(deadlines.id, id)); if (!current) return Response.json({ error: "Scadenza non trovata" }, { status: 404 }); if ((current.recurrence === "monthly" || current.recurrence === "yearly") && payload.completed) { const [year, month, day] = current.date.split("-").map(Number); const nextYear = current.recurrence === "yearly" ? year + 1 : (month === 12 ? year + 1 : year); const nextMonth = current.recurrence === "yearly" ? month : (month === 12 ? 1 : month + 1); const lastDay = new Date(nextYear, nextMonth, 0).getDate(); const date = `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`; const [item] = await db.update(deadlines).set({ date, completed: false }).where(eq(deadlines.id, id)).returning(); return Response.json({ item }); } const [item] = await db.update(deadlines).set({ completed: Boolean(payload.completed) }).where(eq(deadlines.id, id)).returning(); return Response.json({ item }); }
    if (payload.action === "goal") { const name = payload.name?.trim() ?? ""; const target = Number(payload.target); if (!name || !Number.isFinite(target) || target <= 0) return Response.json({ error: "Obiettivo non valido" }, { status: 400 }); const [item] = await db.update(goals).set({ name, targetCents: Math.round(target * 100) }).where(eq(goals.id, id)).returning(); if (!item) return Response.json({ error: "Obiettivo non trovato" }, { status: 404 }); return Response.json({ item: { ...item, target: item.targetCents / 100 } }); }
    if (payload.action === "budget") { const month = payload.month ?? ""; const category = payload.category?.trim() ?? ""; const limit = Number(payload.limit); if (!/^\d{4}-\d{2}$/.test(month) || !category || !Number.isFinite(limit) || limit <= 0) return Response.json({ error: "Budget non valido" }, { status: 400 }); const [item] = await db.update(budgets).set({ month, category, limitCents: Math.round(limit * 100) }).where(eq(budgets.id, id)).returning(); if (!item) return Response.json({ error: "Budget non trovato" }, { status: 404 }); return Response.json({ item: { ...item, limit: item.limitCents / 100 } }); }
    if (payload.action === "deadline") { const title = payload.title?.trim() ?? ""; const days = Number(payload.reminderDays); const person = ["Davide", "Francesca", "Comune"].includes(String(payload.person)) ? String(payload.person) as "Davide" | "Francesca" | "Comune" : "Comune"; if (!title || !payload.date || ![1, 2, 7].includes(days)) return Response.json({ error: "Scadenza non valida" }, { status: 400 }); const recurrence = payload.recurrence === "monthly" || payload.recurrence === "yearly" ? payload.recurrence : "none"; const [item] = await db.update(deadlines).set({ title, date: payload.date, reminderDays: days, note: payload.note?.trim() ?? "", recurrence, person }).where(eq(deadlines.id, id)).returning(); if (!item) return Response.json({ error: "Scadenza non trovata" }, { status: 404 }); return Response.json({ item }); }
    return Response.json({ error: "Azione non valida" }, { status: 400 });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Errore inatteso" }, { status: 500 }); }
}
