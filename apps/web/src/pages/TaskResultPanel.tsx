import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../api/client.js';
import { StatusBadge } from '../components/ui.js';

interface GroupResult {
  perPerson?: Array<{
    name: string;
    status: string;
    latest: {
      availableDates?: string[];
      blocked?: string[];
      notes?: string;
      confidence?: string;
    } | null;
  }>;
}

interface DoctorResult {
  booked?: boolean;
  slot?: string;
  providerName?: string;
  confirmationNumber?: string;
  failureReason?: string;
  recommendedFollowUp?: string;
  notes?: string;
}

export function TaskResultPanel({ task }: { task: Task }): JSX.Element | null {
  const result = parseObject(task.resultStructured);
  if (!result) return null;
  if (task.kind === 'group_coordination') {
    return <GroupResultPanel result={result as GroupResult} />;
  }
  if (task.kind === 'doctor_appointment') {
    return <DoctorResultPanel result={result as DoctorResult} />;
  }
  return null;
}

function GroupResultPanel({ result }: { result: GroupResult }): JSX.Element {
  const people = Array.isArray(result.perPerson) ? result.perPerson : [];
  return (
    <Section padding={4}>
      <VStack gap={3}>
        <Text type="label">Coordination results</Text>
        {people.length === 0 && <Text type="supporting">No participant results were captured.</Text>}
        {people.map((person) => (
          <HStack key={person.name} className="row-surface" gap={4} align="start">
            <StackItem size="fill">
              <VStack gap={1}>
                <Text weight="semibold">{person.name}</Text>
                {person.latest ? (
                  <>
                    <Text type="supporting">
                      Available: {formatList(person.latest.availableDates)}
                    </Text>
                    <Text type="supporting">Blocked: {formatList(person.latest.blocked)}</Text>
                    {person.latest.notes && <Text textWrap="pretty">{person.latest.notes}</Text>}
                    {person.latest.confidence && (
                      <Text type="supporting">Confidence: {person.latest.confidence}</Text>
                    )}
                  </>
                ) : (
                  <Text type="supporting">No response captured.</Text>
                )}
              </VStack>
            </StackItem>
            <StatusBadge status={person.status} />
          </HStack>
        ))}
      </VStack>
    </Section>
  );
}

function DoctorResultPanel({ result }: { result: DoctorResult }): JSX.Element {
  return (
    <Section padding={4}>
      <VStack gap={3}>
        <HStack gap={3} align="center">
          <StackItem size="fill">
            <Text type="label">Appointment result</Text>
          </StackItem>
          <StatusBadge status={result.booked ? 'APPOINTMENT_BOOKED' : 'FAILED'} />
        </HStack>
        <MetadataList columns="multi" label={{ position: 'top' }}>
          <MetadataListItem label="Outcome">
            {result.booked ? 'Appointment booked' : 'Not booked'}
          </MetadataListItem>
          <MetadataListItem label="Appointment">
            {formatDateTime(result.slot) ?? 'Not scheduled'}
          </MetadataListItem>
          <MetadataListItem label="Provider">{result.providerName ?? 'Not provided'}</MetadataListItem>
          <MetadataListItem label="Confirmation">
            {result.confirmationNumber ?? 'Not provided'}
          </MetadataListItem>
          <MetadataListItem label="Reason">
            {result.failureReason ?? 'No failure reported'}
          </MetadataListItem>
          <MetadataListItem label="Recommended follow-up">
            {result.recommendedFollowUp ?? 'None provided'}
          </MetadataListItem>
        </MetadataList>
        {result.notes && <Text textWrap="pretty">{result.notes}</Text>}
      </VStack>
    </Section>
  );
}

function parseObject(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function formatList(values?: string[]): string {
  return values?.length ? values.join(', ') : 'None specified';
}

function formatDateTime(value?: string): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}
