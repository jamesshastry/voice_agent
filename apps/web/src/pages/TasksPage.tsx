import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { api, type Task } from '../api/client.js';
import { useEventStream } from '../api/sse.js';
import { EmptyPanel, ErrorBanner, LinkButton, PageHeader, RouteLink, Stat, StatGrid, StatusBadge } from '../components/ui.js';

const TASK_KIND_OPTIONS = [
  { value: 'all', label: 'All task types' },
  { value: 'group_coordination', label: 'Group coordination' },
  { value: 'doctor_appointment', label: 'Doctor appointment' },
  { value: 'automotive_service', label: 'Automotive service' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function TasksPage(): JSX.Element {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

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

  const visibleTasks = tasks.filter((task) => {
    const kindMatches = kindFilter === 'all' || task.kind === kindFilter;
    const statusMatches =
      statusFilter === 'all' ||
      (statusFilter === 'active'
        ? ['PENDING', 'RUNNING', 'AWAITING_RESPONSES', 'SUMMARIZING'].includes(task.status)
        : task.status === statusFilter);
    return kindMatches && statusMatches;
  });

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
        <VStack gap={3}>
          <HStack gap={3} align="end" wrap="wrap">
            <StackItem size="fill">
              <Selector
                label="Task type"
                value={kindFilter}
                onChange={setKindFilter}
                options={TASK_KIND_OPTIONS}
              />
            </StackItem>
            <StackItem size="fill">
              <Selector
                label="Status"
                value={statusFilter}
                onChange={setStatusFilter}
                options={STATUS_OPTIONS}
              />
            </StackItem>
          </HStack>
          {loading && <Text type="supporting">Loading tasks...</Text>}
          {!loading && tasks.length === 0 && (
            <EmptyPanel
              title="No tasks yet"
              description="Create a coordination or appointment task to start an outreach run."
              actions={<LinkButton to="/new" label="Create task" />}
            />
          )}
          {!loading && tasks.length > 0 && visibleTasks.length === 0 && (
            <EmptyPanel
              title="No matching tasks"
              description="Try a different task type or status."
              actions={
                <Button
                  label="Clear filters"
                  variant="secondary"
                  clickAction={() => {
                    setKindFilter('all');
                    setStatusFilter('all');
                  }}
                />
              }
            />
          )}
          {visibleTasks.map((t) => (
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
        </VStack>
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
