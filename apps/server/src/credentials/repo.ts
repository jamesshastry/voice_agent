import { prisma } from '../db/client.js';

export interface Credentials {
  name?: string; // from User.name
  dob?: string;
  insuranceProvider?: string;
  insuranceMemberId?: string;
  defaultReasonForVisit?: string;
  extra?: Record<string, string>;
}

export async function getCredentials(userId: string): Promise<Credentials | null> {
  const [user, creds] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.userCredentials.findUnique({ where: { userId } }),
  ]);
  if (!user) return null;
  return {
    name: user.name,
    dob: creds?.dob ?? undefined,
    insuranceProvider: creds?.insuranceProvider ?? undefined,
    insuranceMemberId: creds?.insuranceMemberId ?? undefined,
    defaultReasonForVisit: creds?.defaultReasonForVisit ?? undefined,
    extra: creds?.extra ? (JSON.parse(creds.extra) as Record<string, string>) : undefined,
  };
}

export async function upsertCredentials(
  userId: string,
  patch: Omit<Credentials, 'name'>,
): Promise<void> {
  const { extra, ...rest } = patch;
  await prisma.userCredentials.upsert({
    where: { userId },
    create: {
      userId,
      ...rest,
      extra: extra ? JSON.stringify(extra) : null,
    },
    update: {
      ...rest,
      extra: extra ? JSON.stringify(extra) : null,
    },
  });
}
