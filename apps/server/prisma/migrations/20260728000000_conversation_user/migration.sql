ALTER TABLE "Conversation" ADD COLUMN "userId" TEXT;

UPDATE "Conversation" AS conversation
SET "userId" = task."userId"
FROM "TaskTarget" AS task_target
JOIN "Task" AS task ON task."id" = task_target."taskId"
WHERE conversation."taskTargetId" = task_target."id";

CREATE INDEX "Conversation_userId_idx" ON "Conversation"("userId");

ALTER TABLE "Conversation"
ADD CONSTRAINT "Conversation_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
