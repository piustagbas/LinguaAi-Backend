import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DB_FILE, TRIAL_CREDITS } from './config';
import { buildSeedInventory } from './inventory';
import { BurnerDb, BurnerUser, CountryCode, VirtualLine } from './types';

/**
 * Mock database: an in-memory object mirrored to `data/burner-db.json`
 * so state survives restarts. Delete that file (or call POST /api/burner/dev/reset)
 * to start fresh. Swap this module for Mongo/Postgres later; routes only
 * use the helpers exported below.
 */

const SEED_USERS: Array<Pick<BurnerUser, 'id' | 'name'>> = [
  { id: 'demo-user', name: 'Alex (You)' },
  { id: 'friend-user', name: 'Sam (Friend)' },
];

let db: BurnerDb = load();

function seed(): BurnerDb {
  const fresh: BurnerDb = { users: {}, inventory: buildSeedInventory(), activity: [], appMessages: [] };
  for (const u of SEED_USERS) createUser(fresh, u.id, u.name);
  return fresh;
}

function load(): BurnerDb {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as BurnerDb;
    }
  } catch (err) {
    console.warn('[burner] Could not read mock DB, reseeding:', (err as Error).message);
  }
  const fresh = seed();
  persist(fresh);
  return fresh;
}

function persist(data: BurnerDb = db): void {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

function createUser(target: BurnerDb, id: string, name: string): BurnerUser {
  const firstFree = target.inventory.find((l) => !l.assignedTo) ?? null;
  if (firstFree) firstFree.assignedTo = id;

  const user: BurnerUser = {
    id,
    name,
    activeLineId: firstFree?.id ?? null,
    trialCredits: TRIAL_CREDITS,
    isPremium: false,
    createdAt: new Date().toISOString(),
  };
  target.users[id] = user;
  return user;
}

export const newId = (): string => crypto.randomUUID();

/* ----------------------------- Users ----------------------------- */

export function getOrCreateUser(id: string): BurnerUser {
  const existing = db.users[id];
  if (existing) return existing;
  const user = createUser(db, id, `Guest ${id.slice(0, 6)}`);
  persist();
  return user;
}

export function listUsers(): BurnerUser[] {
  return Object.values(db.users);
}

export function saveUser(user: BurnerUser): void {
  db.users[user.id] = user;
  persist();
}

/* --------------------------- Inventory --------------------------- */

export function getInventory(): VirtualLine[] {
  return db.inventory;
}

export function getLine(lineId: string | null): VirtualLine | null {
  return lineId ? db.inventory.find((l) => l.id === lineId) ?? null : null;
}

export function findFreeLine(country: CountryCode, userId: string): VirtualLine | null {
  return (
    db.inventory.find((l) => l.country === country && (l.assignedTo === null || l.assignedTo === userId)) ?? null
  );
}

/** Releases the user's current line and assigns the new one. */
export function assignLine(user: BurnerUser, line: VirtualLine): void {
  const previous = getLine(user.activeLineId);
  if (previous && previous.id !== line.id) previous.assignedTo = null;
  line.assignedTo = user.id;
  user.activeLineId = line.id;
  persist();
}

/* ---------------------- Activity & chat logs --------------------- */

export function logActivity(entry: BurnerDb['activity'][number]): void {
  db.activity.unshift(entry);
  db.activity = db.activity.slice(0, 200);
  persist();
}

export function getActivity(userId: string, limit = 20) {
  return db.activity.filter((a) => a.userId === userId).slice(0, limit);
}

export function addAppMessage(message: BurnerDb['appMessages'][number]): void {
  db.appMessages.push(message);
  persist();
}

export function getConversation(a: string, b: string) {
  return db.appMessages.filter(
    (m) => (m.fromUserId === a && m.toUserId === b) || (m.fromUserId === b && m.toUserId === a),
  );
}

/* ------------------------------ Dev ------------------------------ */

export function resetDb(): void {
  db = seed();
  persist();
}
