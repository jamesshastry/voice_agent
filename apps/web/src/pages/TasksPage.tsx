import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { api, type Task } from '../api/client.js';
import { useEventStream } from '../api/sse.js';
import { EmptyPanel, ErrorBanner, LinkButton, PageHeader, RouteLink, Stat, StatGrid, StatusBadge } from '../components/ui.js';

export function TasksPage(): JSX.Element {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      setTasks(await api.listTasks());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEventStream(useCallback(() => void refresh(), [refresh]));

  return (
    <VStack gap={5}>
      <PageHeader
        title="Tasks"
        description="Monitor outreach work, inspect responses, and jump back into running coordination."
        actions={
          <HStack gap={2} align="center">
            <Button label="Refresh" variant="secondary" clickAction={refresh} />
            <LinkButton to="/new" label="Create task" />
          </HStack>
        }
      />

      <StatGrid>
        <Stat label="Total tasks" value={tasks.length} />
        <Stat label="Running" value={tasks.filter((task) => ['RUNNING', 'AWAITING_RESPONSES'].includes(task.status)).length} />
        <Stat label="Completed" value={tasks.filter((task) => task.status === 'COMPLETED').length} />
      </StatGrid>

      <ErrorBanner error={error} action={<Button label="Try again" variant="secondary" clickAction={refresh} />} />

      <Section padding={4}>
        {loading && <Text type="supporting">Loading tasks...</Text>}
        {!loading && tasks.length === 0 && (
          <EmptyPanel
            title="No tasks yet"
            description="Create a coordination or appointment task to start an outreach run."
            actions={<LinkButton to="/new" label="Create task" />}
          />
        )}
        {tasks.map((t) => (
          <HStack key={t.id} className="row-surface" gap={4} align="center">
            <StackItem size="fill">
              <VStack gap={1}>
                <RouteLink to={`/tasks/${t.id}`}>
                  <Text weight="semibold">{t.title}</Text>
                </RouteLink>
                <Text type="supporting">
                  {formatKind(t.kind)} · Created {new Date(t.createdAt).toLocaleString()}
                </Text>
                {t.resultSummary && (
                  <Text type="supporting" color="primary" maxLines={2}>
                    {t.resultSummary}
                  </Text>
                )}
              </VStack>
            </StackItem>
            <StatusBadge status={t.status} />
          </HStack>
        ))}
      </Section>
    </VStack>
  );
}

function formatKind(kind: string): string {
  return kind
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
