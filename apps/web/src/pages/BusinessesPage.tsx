import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Target } from '../api/client.js';
import { ConfirmDeleteButton, EmptyPanel, ErrorBanner, PageHeader, Stat, StatGrid } from '../components/ui.js';

export function BusinessesPage(): JSX.Element {
  const [targets, setTargets] = useState<Target[]>([]);
  const [editing, setEditing] = useState<Partial<Target> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (): Promise<void> => {
    try {
      setError(null);
      setTargets(await api.listTargets('business'));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (): Promise<void> => {
    if (!editing) return;
    try {
      if (editing.id) {
        await api.updateTarget(editing.id, editing);
      } else {
        await api.createTarget({
          kind: 'business',
          name: editing.name ?? '',
          phoneE164: editing.phoneE164 ?? '',
          email: null,
          ivrHints: editing.ivrHints ?? null,
          hours: editing.hours ?? null,
          notes: editing.notes ?? null,
        });
      }
      setEditing(null);
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async (id: string): Promise<void> => {
    await api.deleteTarget(id);
    await load();
  };

  return (
    <VStack gap={5}>
      <PageHeader
        title="Businesses"
        description="Offices and organizations the agent can call, with IVR and scheduling context."
        actions={
          <Button
            label="Add business"
            variant="primary"
          onClick={() =>
            setEditing({
              kind: 'business',
              name: '',
              phoneE164: '+1',
              ivrHints: '',
              hours: '',
              notes: '',
            })
          }
          />
        }
      />

      <StatGrid>
        <Stat label="Businesses" value={targets.length} />
        <Stat label="With IVR hints" value={targets.filter((target) => target.ivrHints).length} />
      </StatGrid>

      <ErrorBanner error={error} />

      <Section padding={4}>
        {loading && <Text type="supporting">Loading businesses...</Text>}
        {!loading && targets.length === 0 && (
          <EmptyPanel
            title="No businesses yet"
            description="Add an office or business before creating an appointment task."
            actions={<Button label="Add business" variant="primary" onClick={() => setEditing({ kind: 'business', name: '', phoneE164: '+1', ivrHints: '', hours: '', notes: '' })} />}
          />
        )}
        {targets.map((t) => (
          <HStack key={t.id} className="row-surface" gap={4} align="center">
            <StackItem size="fill">
              <VStack gap={1}>
                <Text weight="semibold">{t.name}</Text>
                <Text type="supporting">
                {t.phoneE164}
                {t.hours ? ` · ${t.hours}` : ''}
                {t.ivrHints ? ` · IVR: ${t.ivrHints}` : ''}
                </Text>
              </VStack>
            </StackItem>
            <HStack gap={2}>
              <Button label="Edit" variant="secondary" onClick={() => setEditing(t)} />
              <ConfirmDeleteButton
                label="Delete"
                confirmation={`Delete ${t.name}? This removes it from future appointment task setup.`}
                onConfirm={() => remove(t.id)}
              />
            </HStack>
          </HStack>
        ))}
      </Section>

      {editing && (
        <Section padding={4}>
          <VStack gap={4}>
            <Text type="large">{editing.id ? 'Edit business' : 'New business'}</Text>
            <FormLayout>
              <TextInput
                label="Name"
                description='For example, "Dr. Lee&apos;s office".'
                value={editing.name ?? ''}
                onChange={(value) => setEditing({ ...editing, name: value })}
                isRequired
              />
              <TextInput
                label="Phone"
                description="Use E.164 format, for example +15551234567."
                value={editing.phoneE164 ?? ''}
                onChange={(value) => setEditing({ ...editing, phoneE164: value })}
                isRequired
              />
              <TextInput
                label="IVR hints"
                description='Free text, for example "press 2 for appointments".'
                value={editing.ivrHints ?? ''}
                onChange={(value) => setEditing({ ...editing, ivrHints: value })}
                isOptional
              />
              <TextInput
                label="Hours"
                value={editing.hours ?? ''}
                onChange={(value) => setEditing({ ...editing, hours: value })}
                isOptional
              />
              <TextArea
                label="Notes"
                value={editing.notes ?? ''}
                onChange={(value) => setEditing({ ...editing, notes: value })}
                isOptional
                rows={3}
              />
            </FormLayout>
            <HStack gap={2}>
              <Button label="Save business" variant="primary" clickAction={save} />
              <Button label="Cancel" variant="secondary" onClick={() => setEditing(null)} />
            </HStack>
          </VStack>
        </Section>
      )}
    </VStack>
  );
}
