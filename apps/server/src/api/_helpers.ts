import { config } from '../config.js';
import { prisma } from '../db/client.js';
import type { User } from '@prisma/client';

/**
 * The single user for this deployment. A fresh database gets that user from
 * the environment on first use, because a self-hoster shouldn't have to find
 * a seed command before the first page loads.
 */
export async function requireUser(): Promise<User> {
  const existing = await prisma.user.findFirst();
  if (existing) return existing;
  return prisma.user.upsert({
    where: { phoneE164: config.SEED_USER_PHONE_E164 },
    update: {},
    create: {
      name: config.SEED_USER_NAME,
      phoneE164: config.SEED_USER_PHONE_E164,
      email: config.SEED_USER_EMAIL || null,
      credentials: { create: {} },
    },
  });
}
