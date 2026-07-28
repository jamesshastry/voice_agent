import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useParams } from 'react-router-dom';
import { api, type Task, type TaskTargetWithTarget } from '../api/client.js';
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

export function TaskDetailPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);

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

      <Section padding={4}>
        <VStack gap={3}>
          <Text type="label">Targets</Text>
          {(task.targets ?? []).length === 0 && <Text type="supporting">No targets are attached to this task.</Text>}
          {(task.targets ?? []).map((tt) => (
            <TargetRow key={tt.id} tt={tt} />
          ))}
        </VStack>
      </Section>
    </VStack>
  );
}

function TargetRow({ tt }: { tt: TaskTargetWithTarget }): JSX.Element {
  let ask: string | undefined;
  try {
    const params = JSON.parse(tt.playbookParams) as { ask?: string };
    ask = params.ask;
  } catch {
    // not a group_coordination task — no ask
  }
  return (
    <HStack className="row-surface" gap={4} align="center">
      <StackItem size="fill">
        <VStack gap={1}>
          <Text weight="semibold">{tt.target.name}</Text>
          <Text type="supporting">
            {tt.target.kind} · {tt.target.phoneE164}
          </Text>
          {ask && <Text type="supporting">Ask: {ask}</Text>}
          <Text type="supporting">
            {tt.attemptCount} attempt{tt.attemptCount === 1 ? '' : 's'}
            {tt.responses && tt.responses.length > 0 && ` · ${tt.responses.length} response(s)`}
          </Text>
        </VStack>
      </StackItem>
      <StatusBadge status={tt.status} />
    </HStack>
  );
}
