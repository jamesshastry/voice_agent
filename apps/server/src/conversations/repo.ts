import { prisma } from '../db/client.js';

export async function appendSmsTurn(
  userId: string,
  taskTargetId: string,
  role: 'user' | 'agent',
  text: string,
): Promise<void> {
  let conversation = await prisma.conversation.findFirst({
    where: { userId, taskTargetId, channel: 'sms', endedAt: null },
    select: { id: true },
  });
  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { userId, taskTargetId, channel: 'sms' },
      select: { id: true },
    });
  }
  await prisma.turn.create({
    data: { conversationId: conversation.id, role, text },
  });
}
