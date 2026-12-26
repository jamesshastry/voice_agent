import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Section } from '@astryxdesign/core/Section';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { api, type DecisionTemplate } from '../api/client.js';
import { ErrorBanner, PageHeader } from '../components/ui.js';

export function LearnPage(): JSX.Element {
  const [items, setItems] = useState<DecisionTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.listDecisionTemplates().then(setItems).catch((e) => setError(String(e)));
  }, []);
  return (
    <VStack gap={5}>
      <PageHeader
        title="Learn the decisions"
        description="Each experiment answers one buying question. This page says what to trust, what to ignore, and what still can't run."
      />
      <ErrorBanner title="Lessons did not load" error={error} />
      <Section padding={4}>
        <VStack gap={3}>
          <Text type="large">Live faces</Text>
          <Text>
            Voice only is a floor for delay, not a rival product. A face that feels warm while it waits can
            beat a faster face that freezes, which is why ratings sit beside timings and neither one wins alone.
          </Text>
          <Text type="supporting">
            Current limit: live reply time stops when the worker hands audio to the face. It doesn't yet
            include everything the face and browser add before you hear it.
          </Text>
        </VStack>
      </Section>
      {items.map((item) => (
        <Section key={item.id} padding={4}>
          <VStack gap={2}>
            <HStack gap={2} align="center" wrap="wrap">
              <Text type="large">{item.title}</Text>
              <Badge variant={item.status === 'executable' ? 'success' : 'warning'} label={item.status} />
              <Badge variant="neutral" label={item.level} />
            </HStack>
            <Text>{item.question}</Text>
            <Text type="supporting">{item.description}</Text>
            <Text type="supporting">Trust: {item.trustedMetrics.join(', ')}.</Text>
            <Text type="supporting">Don't use it for: {item.ignoredMetrics.join(', ')}.</Text>
            {item.tradeoffs.map((line) => <Text key={line} type="supporting">Tradeoff: {line}</Text>)}
            <Text type="supporting">{item.reportGuidance}</Text>
            {item.nextExperiment && <Text type="supporting">Next: {item.nextExperiment}</Text>}
          </VStack>
        </Section>
      ))}
    </VStack>
  );
}
