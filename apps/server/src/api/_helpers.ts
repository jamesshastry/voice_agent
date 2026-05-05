import { prisma } from '../db/client.js';
import type { User } from '@prisma/client';

/**
 * v1: returns the single seeded user. v2: returns the authenticated user.
 * Centralizing this means all routes upgrade to multi-user with one change.
 */
export async function requireUser(): Promise<User> {
  const user = await prisma.user.findFirst();
  if (!user) throw new Error('No seeded user — run `npm run db:seed`');
  return user;
}
