import type { getDb } from './index';

export async function ensureGoalPlans(db: Awaited<ReturnType<typeof getDb>>) {
  await db.$client.prepare('CREATE TABLE IF NOT EXISTS goal_plans (goal_id INTEGER PRIMARY KEY, source TEXT NOT NULL, destination TEXT NOT NULL, entries TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
}
