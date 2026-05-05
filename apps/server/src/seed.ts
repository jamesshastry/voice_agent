import { config } from './config.js';
import { prisma } from './db/client.js';

async function seed(): Promise<void> {
  const existing = await prisma.user.findUnique({
    where: { phoneE164: config.SEED_USER_PHONE_E164 },
  });

  if (existing) {
    console.log(`✓ User already seeded: ${existing.name} (${existing.phoneE164})`);
    return;
  }

  const user = await prisma.user.create({
    data: {
      name: config.SEED_USER_NAME,
      phoneE164: config.SEED_USER_PHONE_E164,
      email: config.SEED_USER_EMAIL || null,
      credentials: { create: {} },
    },
  });
  console.log(`✓ Seeded user: ${user.name} (${user.phoneE164})`);
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
