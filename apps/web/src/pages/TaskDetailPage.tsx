import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useParams } from 'react-router-dom';
import {
  api,
  type CallAttempt,
  type Message,
  type Task,
  type TaskResponse,
  type TaskTargetWithTarget,
} from '../api/client.js';
import { useEventStream } from '../api/sse.js';
import {
  ConfirmDeleteButton,
  ErrorBanner,
  LinkButton,
  LabeledStatus,
  PageHeader,
  Stat,
  StatGrid,
  StatusBadge,
} from '../components/ui.js';
import { AutomotiveTaskPanel } from './AutomotiveTaskPanel.js';
import { TaskResultPanel } from './TaskResultPanel.js';

export function TaskDetailPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      setTask(await api.getTask(id));
    } catch (e) {
      setError(String(e));
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEventStream(useCallback(() => void refresh(), [refresh]));

  if (!task) {
    return (
      <VStack gap={4}>
        <PageHeader title="Task detail" description="Loading the current task state." />
        <ErrorBanner error={error} />
        {!error && <Text type="supporting">Loading task...</Text>}
      </VStack>
    );
  }

  const isCancellable = task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && task.status !== 'FAILED';

  return (
    <VStack gap={5}>
      <PageHeader
        title={task.title}
        description={task.context || 'Task state and target progress.'}
        meta={<LabeledStatus status={task.status} />}
        actions={
          <HStack gap={2}>
            <LinkButton to="/" label="Back to tasks" />
            {isCancellable && (
              <ConfirmDeleteButton
                label="Cancel task"
                confirmation="Cancel this task? Running outreach for this task will stop."
                onConfirm={async () => {
                  await api.cancelTask(task.id);
                  await refresh();
                }}
              />
            )}
          </HStack>
        }
      />

      <StatGrid>
        <Stat label="Targets" value={task.targets?.length ?? 0} />
        <Stat label="Created" value={new Date(task.createdAt).toLocaleDateString()} description={new Date(task.createdAt).toLocaleTimeString()} />
        <Stat label="Timeout" value={new Date(task.timeoutAt).toLocaleDateString()} description={new Date(task.timeoutAt).toLocaleTimeString()} />
      </StatGrid>

      <ErrorBanner error={error} />
      {notice && (
        <Banner
          status="success"
          title={notice}
          isDismissable
          onDismiss={() => setNotice(null)}
        />
      )}

      <Section padding={4}>
        <VStack gap={3}>
          <Text type="label">Task summary</Text>
          <Text type="supporting">Kind: {task.kind}</Text>
          {task.resultSummary ? (
            <Text textWrap="pretty">{task.resultSummary}</Text>
          ) : (
            <Text type="supporting">No result summary yet. This task is still collecting outcomes or has not produced a final summary.</Text>
          )}
        </VStack>
      </Section>

      {task.kind === 'automotive_service' && <AutomotiveTaskPanel task={task} />}
      <TaskResultPanel task={task} />

      <Section padding={4}>
        <VStack gap={3}>
          <Text type="label">Targets</Text>
          {(task.targets ?? []).length === 0 && <Text type="supporting">No targets are attached to this task.</Text>}
          {(task.targets ?? []).map((tt) => (
            <TargetRow
              key={tt.id}
              tt={tt}
              taskStatus={task.status}
              onRetry={async () => {
                try {
                  setError(null);
                  await api.retryTaskTarget(task.id, tt.id);
                  setNotice(`Started another call to ${tt.target.name}.`);
                  await refresh();
                } catch (retryError) {
                  setError(String(retryError));
                }
              }}
            />
          ))}
        </VStack>
      </Section>
    </VStack>
  );
}

function TargetRow({
  tt,
  taskStatus,
  onRetry,
}: {
  tt: TaskTargetWithTarget;
  taskStatus: string;
  onRetry: () => Promise<void>;
}): JSX.Element {
  let ask: string | undefined;
  try {
    const params = JSON.parse(tt.playbookParams) as { ask?: string };
    ask = params.ask;
  } catch {
    // not a group_coordination task — no ask
  }
  const activeAttempt = tt.attempts?.some((attempt) => attempt.outcome === 'IN_PROGRESS');
  const canRetry =
    ['RUNNING', 'AWAITING_RESPONSES'].includes(taskStatus) &&
    tt.status === 'CONTACTING' &&
    !activeAttempt;

  return (
    <VStack className="row-surface" gap={2}>
      <Collapsible
        defaultIsOpen={false}
        trigger={
          <HStack gap={4} align="center">
            <StackItem size="fill">
              <VStack gap={1}>
                <Text weight="semibold">{tt.target.name}</Text>
                <Text type="supporting">
                  {tt.target.kind} · {tt.target.phoneE164}
                </Text>
                {ask && <Text type="supporting">Ask: {ask}</Text>}
                <Text type="supporting">
                  {tt.attemptCount} attempt{tt.attemptCount === 1 ? '' : 's'}
                  {Boolean(tt.responses?.length) && ` · ${tt.responses?.length} response(s)`}
                  {Boolean(tt.messages?.length) && ` · ${tt.messages?.length} message(s)`}
                </Text>
              </VStack>
            </StackItem>
            <StatusBadge status={tt.status} />
          </HStack>
        }
      >
        <VStack className="target-detail" gap={4}>
          <HStack gap={3} align="center" wrap="wrap">
            <StackItem size="fill">
              <Text type="supporting">
                {activeAttempt
                  ? 'A call is currently in progress.'
                  : canRetry
                    ? 'No call is active. You can retry now instead of waiting for the scheduled retry.'
                    : 'Outreach details and captured history.'}
              </Text>
            </StackItem>
            {canRetry && <Button label="Retry now" size="sm" clickAction={onRetry} />}
          </HStack>
          <Divider />
          <CapturedResponses responses={tt.responses ?? []} />
          <Divider />
          <ActivityTimeline
            attempts={tt.attempts ?? []}
            messages={tt.messages ?? []}
            responses={tt.responses ?? []}
          />
          <Divider />
          <Transcript target={tt} />
        </VStack>
      </Collapsible>
    </VStack>
  );
}

function CapturedResponses({ responses }: { responses: TaskResponse[] }): JSX.Element {
  return (
    <VStack gap={2}>
      <Text type="label">Captured responses</Text>
      {responses.length === 0 && <Text type="supporting">No structured response captured yet.</Text>}
      {responses.map((response) => (
        <VStack key={response.id} gap={2}>
          <HStack gap={2} align="center" wrap="wrap">
            <StatusBadge status={response.source.toUpperCase()} />
            <Timestamp value={response.capturedAt} format="date_time" />
          </HStack>
          <CodeBlock
            code={formatJson(response.payload)}
            language="json"
            hasLanguageLabel={false}
            hasCopyButton={false}
            isWrapped
            size="sm"
            width="100%"
            container="section"
          />
        </VStack>
      ))}
    </VStack>
  );
}

function ActivityTimeline({
  attempts,
  messages,
  responses,
}: {
  attempts: CallAttempt[];
  messages: Message[];
  responses: TaskResponse[];
}): JSX.Element {
  const activity = [
    ...attempts.map((attempt) => ({
      id: `call-${attempt.id}`,
      at: attempt.startedAt,
      title: `${capitalize(attempt.direction)} call`,
      detail: attempt.endedAt ? `Ended ${new Date(attempt.endedAt).toLocaleString()}` : 'In progress',
      status: attempt.outcome === 'COMPLETED' ? 'CALL_ENDED' : attempt.outcome,
    })),
    ...messages.map((message) => ({
      id: `message-${message.id}`,
      at: message.createdAt,
      title: `${capitalize(message.direction)} SMS`,
      detail: message.body,
      status: message.status,
    })),
    ...responses.map((response) => ({
      id: `response-${response.id}`,
      at: response.capturedAt,
      title: 'Structured response captured',
      detail: `Source: ${response.source}`,
      status: 'RESPONDED',
    })),
  ].sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());

  return (
    <VStack gap={2}>
      <Text type="label">Activity timeline</Text>
      {activity.length === 0 && <Text type="supporting">No outreach activity yet.</Text>}
      {activity.map((item) => (
        <HStack key={item.id} className="activity-row" gap={3} align="start">
          <StackItem size="fill">
            <VStack gap={0.5}>
              <Text weight="semibold">{item.title}</Text>
              <Text type="supporting" textWrap="pretty">{item.detail}</Text>
              <Timestamp value={item.at} format="date_time" />
            </VStack>
          </StackItem>
          <StatusBadge status={item.status} />
        </HStack>
      ))}
    </VStack>
  );
}

function Transcript({ target }: { target: TaskTargetWithTarget }): JSX.Element {
  const conversations = target.conversations ?? [];
  return (
    <VStack gap={3}>
      <Text type="label">Conversation transcripts</Text>
      {conversations.length === 0 && <Text type="supporting">No conversation transcript is available yet.</Text>}
      {conversations.map((conversation, index) => (
        <VStack key={conversation.id} gap={2}>
          <HStack gap={2} align="center" wrap="wrap">
            <Text weight="semibold">Conversation {index + 1}</Text>
            <Text type="supporting">{conversation.channel.replaceAll('_', ' ')}</Text>
            <Timestamp value={conversation.startedAt} format="date_time" />
          </HStack>
          {conversation.turns.length === 0 && (
            <Text type="supporting">The call connected, but no speech was transcribed.</Text>
          )}
          {conversation.turns.map((turn) => (
            <VStack key={turn.id} className="transcript-turn" gap={1}>
              <HStack gap={2} align="center">
                <Text type="supporting" weight="semibold">{formatRole(turn.role)}</Text>
                <Timestamp value={turn.at} format="time" />
              </HStack>
              {turn.text && <Text textWrap="pretty">{turn.text}</Text>}
              {turn.toolCall && <Text type="supporting">{formatToolCall(turn.toolCall)}</Text>}
            </VStack>
          ))}
        </VStack>
      ))}
    </VStack>
  );
}

function formatJson(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function formatToolCall(value: string): string {
  try {
    const parsed = JSON.parse(value) as { name?: string };
    return parsed.name ? `Agent action: ${parsed.name.replaceAll('_', ' ')}` : 'Agent action recorded';
  } catch {
    return 'Agent action recorded';
  }
}

function formatRole(role: string): string {
  if (role === 'agent') return 'Agent';
  if (role === 'user') return 'Caller';
  return 'System';
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
