import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table } from '@astryxdesign/core/Table';
import { pixel, proportional, type TableColumn } from '@astryxdesign/core/Table/utils';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  api,
  type DecisionTemplate,
  type ExperimentRun,
  type ExperimentTurnMetric,
  type ExperimentVote,
} from '../api/client.js';
import {
  EmptyPanel,
  ErrorBanner,
  PageHeader,
  Stat,
  StatGrid,
  readableError,
} from '../components/ui.js';

const DEFAULT_SCENARIOS = [
  { value: 'coaching_reflective', label: 'Coaching reflective' },
  { value: 'doctor_appointment', label: 'Doctor appointment' },
  { value: 'difficult_conversation', label: 'Difficult conversation' },
];

const ALL_SCENARIOS = [
  ...DEFAULT_SCENARIOS,
  { value: 'team_coordination', label: 'Team coordination' },
  { value: 'quick_scheduling_qa', label: 'Quick scheduling QA' },
  { value: 'multilingual_accented', label: 'Multilingual accented' },
];

const ALL_ARMS = [
  { value: 'baseline', label: 'Baseline S2S marin' },
  { value: 's2s-cedar-fast-vad', label: 'S2S cedar fast VAD' },
  { value: 'cascaded-openai', label: 'Cascaded OpenAI' },
  { value: 'cascaded-deepgram-elevenlabs', label: 'Cascaded Deepgram + ElevenLabs' },
  { value: 'cascaded-anthropic', label: 'Cascaded Anthropic Haiku' },
];

interface TurnRow extends Record<string, unknown> {
  id: string;
  scenario: string;
  arm: string;
  path: string;
  turnIndex: number;
  sampleIndex: number;
  e2eLatencyMs: number | null;
}

interface MetricEvent {
  name: string;
  at: number;
  data?: Record<string, unknown>;
}

interface EventRow extends Record<string, unknown> {
  id: string;
  name: string;
  at: string;
  offsetMs: number;
  data: string;
}

interface RunRow extends Record<string, unknown> {
  id: string;
  name: string;
  mode: string;
  status: string;
  createdAt: string;
  turns: number;
  votes: number;
}

interface Manifest {
  sampleSize?: number;
  decision?: {
    templateId: string;
    level: 'basic' | 'advanced';
    question: string;
    trustedMetrics: string[];
    ignoredMetrics: string[];
    reportGuidance: string;
  };
  arms?: Array<{ id: string; label?: string }>;
  scenarios?: string[];
  matrix?: Array<{ arm: string; scenario: string }>;
}

export function ExperimentsPage(): JSX.Element {
  const [runs, setRuns] = useState<ExperimentRun[]>([]);
  const [decisions, setDecisions] = useState<DecisionTemplate[]>([]);
  const [selected, setSelected] = useState<ExperimentRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [sampleSize, setSampleSize] = useState(20);
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<string[]>(DEFAULT_SCENARIOS.map((scenario) => scenario.value));
  const [arms, setArms] = useState<string[]>(ALL_ARMS.map((arm) => arm.value));

  useEffect(() => {
    void refreshRuns();
    void refreshDecisions();
  }, []);

  const refreshDecisions = async (): Promise<void> => {
    try {
      setDecisions(await api.listDecisionTemplates());
    } catch (err) {
      setLoadError(String(err));
    }
  };

  const refreshRuns = async (): Promise<void> => {
    setLoadError(null);
    try {
      const nextRuns = await api.listExperimentRuns();
      setRuns(nextRuns);
      if (selected) {
        setSelected(await api.getExperimentRun(selected.id));
      }
    } catch (err) {
      setLoadError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const startRun = async (): Promise<void> => {
    setError(null);
    setStarting(true);
    try {
      const run = await api.startExperimentRun({
        name: name.trim() || undefined,
        sampleSize,
        scenarios,
        arms,
        decisionTemplateId: selectedDecision?.status === 'executable' ? selectedDecision.id : undefined,
      });
      const fullRun = await api.getExperimentRun(run.id);
      setSelected(fullRun);
      setName('');
      await refreshRuns();
    } catch (err) {
      setError(String(err));
    } finally {
      setStarting(false);
    }
  };

  const selectedDecision = decisions.find((decision) => decision.id === decisionId) ?? null;

  const applyDecision = (nextId: string | null): void => {
    setDecisionId(nextId);
    const decision = decisions.find((candidate) => candidate.id === nextId);
    if (!decision || decision.status !== 'executable') return;
    setSampleSize(decision.recommendedSampleSize);
    setScenarios(decision.defaultScenarios);
    setArms(decision.defaultArms.filter((arm) => ALL_ARMS.some((candidate) => candidate.value === arm)));
  };

  const open = async (id: string): Promise<void> => {
    setLoadError(null);
    try {
      setSelected(await api.getExperimentRun(id));
    } catch (err) {
      setLoadError(String(err));
    }
  };

  const runRows = useMemo<RunRow[]>(
    () =>
      runs.map((run) => ({
        id: run.id,
        name: run.name,
        mode: run.mode,
        status: run.status,
        createdAt: new Date(run.createdAt).toLocaleString(),
        turns: run._count?.turns ?? 0,
        votes: run._count?.votes ?? 0,
      })),
    [runs],
  );
  const runColumns = useMemo<TableColumn<RunRow>[]>(
    () => [
      {
        key: 'name',
        header: 'Run',
        width: proportional(2),
        renderCell: (row) => (
          <button className="table-link" type="button" onClick={() => void open(row.id)}>
            {row.name}
          </button>
        ),
      },
      {
        key: 'mode',
        header: 'Mode',
        width: pixel(96),
        renderCell: (row) => <Badge variant="neutral" label={row.mode} />,
      },
      {
        key: 'status',
        header: 'Status',
        width: pixel(112),
        renderCell: (row) => <Badge variant={statusVariant(row.status)} label={row.status} />,
      },
      { key: 'turns', header: 'Turns', width: pixel(84) },
      { key: 'votes', header: 'Votes', width: pixel(84) },
      { key: 'createdAt', header: 'Created', width: proportional(1.4) },
    ],
    [],
  );

  return (
    <VStack gap={5}>
      <PageHeader
        title="Experiments"
        description="Start replay runs, compare voice architecture arms, and capture blind A/B decisions from the web using the same backend as the CLI."
        actions={<Button label="Refresh runs" variant="secondary" clickAction={refreshRuns} />}
      />

      <StatGrid>
        <Stat label="Runs" value={runs.length} />
        <Stat label="Decision templates" value={decisions.length} description="Basic and advanced" />
        <Stat label="Selected scenarios" value={scenarios.length} description="Anchor-first by default" />
        <Stat label="Selected arms" value={arms.length} description="Provider-gated arms may be skipped" />
      </StatGrid>

      <ErrorBanner title="Experiment did not start" error={error} />
      <ErrorBanner title="Experiment data did not load" error={loadError} />

      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Start replay experiment</Text>
          <FormLayout>
            <Selector
              label="Decision"
              description="Choose a decision template to pre-fill the experiment. Advanced planned templates are visible but not executable yet."
              value={decisionId}
              onChange={applyDecision}
              hasClear
              placeholder="Manual arm/scenario selection"
              options={[
                {
                  type: 'section',
                  title: 'Basic decisions',
                  options: decisions
                    .filter((decision) => decision.level === 'basic')
                    .map((decision) => ({
                      value: decision.id,
                      label: `${decision.title}${decision.status === 'planned' ? ' (planned)' : ''}`,
                    })),
                },
                {
                  type: 'section',
                  title: 'Advanced decisions',
                  options: decisions
                    .filter((decision) => decision.level === 'advanced')
                    .map((decision) => ({
                      value: decision.id,
                      label: `${decision.title}${decision.status === 'planned' ? ' (planned)' : ''}`,
                    })),
                },
              ]}
            />
            {selectedDecision && (
              <Section variant="muted" padding={3}>
                <VStack gap={2}>
                  <HStack gap={2} wrap="wrap" align="center">
                    <Badge variant={selectedDecision.level === 'basic' ? 'blue' : 'purple'} label={selectedDecision.level} />
                    <Badge variant={selectedDecision.status === 'executable' ? 'success' : 'warning'} label={selectedDecision.status} />
                  </HStack>
                  <Text>{selectedDecision.question}</Text>
                  <Text type="supporting">{selectedDecision.description}</Text>
                  <Text type="supporting">Trusted metrics: {selectedDecision.trustedMetrics.join(', ')}</Text>
                </VStack>
              </Section>
            )}
            <TextInput
              label="Run name"
              value={name}
              onChange={setName}
              placeholder="voice experiment"
              isOptional
            />
            <NumberInput
              label="Usable samples per turn"
              description="The runner collects one extra warm-up sample and discards it."
              value={sampleSize}
              onChange={setSampleSize}
              min={1}
              max={50}
              step={1}
              isIntegerOnly
              units="samples"
            />
            <MultiSelector
              label="Scenarios"
              value={scenarios}
              onChange={setScenarios}
              options={ALL_SCENARIOS}
              triggerDisplay="badges"
              hasSelectAll
              selectAllLabel="Select all scenarios"
            />
            <MultiSelector
              label="Arms"
              value={arms}
              onChange={setArms}
              options={ALL_ARMS}
              triggerDisplay="count"
              hasSelectAll
              selectAllLabel="Select all arms"
            />
          </FormLayout>
          <HStack gap={2} align="center" wrap="wrap">
            <Button
              label="Start run"
              variant="primary"
              isLoading={starting}
              isDisabled={scenarios.length === 0 || arms.length === 0 || selectedDecision?.status === 'planned'}
              clickAction={startRun}
            />
            <Text type="supporting">
              Missing provider keys are skipped by the server; the manifest records replay-executable arms.
            </Text>
          </HStack>
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={4}>
          <HStack gap={3} align="center">
            <StackItem size="fill">
              <Text type="large">Runs</Text>
            </StackItem>
            {loading && <Text type="supporting">Loading...</Text>}
          </HStack>
          {!loading && runs.length === 0 ? (
            <EmptyPanel
              title="No experiment runs yet"
              description="Start a replay experiment to generate turns, metrics, and blind comparison pairs."
            />
          ) : (
            <div className="table-region">
              <Table
                data={runRows}
                idKey="id"
                density="compact"
                dividers="rows"
                hasHover
                columns={runColumns}
              />
            </div>
          )}
        </VStack>
      </Section>

      {selected && (
        <RunDetail
          run={selected}
          onChanged={async () => {
            setSelected(await api.getExperimentRun(selected.id));
            await refreshRuns();
          }}
        />
      )}
    </VStack>
  );
}

function RunDetail({ run, onChanged }: { run: ExperimentRun; onChanged: () => Promise<void> }): JSX.Element {
  const turns = run.turns ?? [];
  const votes = run.votes ?? [];
  const manifest = parseManifest(run.manifest);
  const firstPair = findFirstUnvotedPair(turns, votes);
  const [status, setStatus] = useState<string | null>(null);
  const [traceTurnId, setTraceTurnId] = useState<string | null>(null);
  const traceTurn = turns.find((turn) => turn.id === traceTurnId) ?? turns[0] ?? null;

  const vote = async (winner: 'A' | 'B' | 'tie'): Promise<void> => {
    if (!firstPair) return;
    await api.voteOnExperimentClip(run.id, {
      scenario: firstPair.scenario,
      turnIndex: firstPair.turnIndex,
      armA: firstPair.armA,
      armB: firstPair.armB,
      winner,
    });
    setStatus('Vote saved. Next comparison loaded.');
    await onChanged();
  };

  const averageLatency = average(
    turns
      .map((turn) => parseMetrics(turn.metrics).e2eLatencyMs)
      .filter((value): value is number => typeof value === 'number'),
  );

  return (
    <Section padding={4}>
      <VStack gap={4}>
        <HStack gap={3} align="start" wrap="wrap">
          <StackItem size="fill">
            <VStack gap={1}>
              <Text type="large">{run.name}</Text>
              <Text type="supporting">
                {manifest.scenarios?.length ?? 0} scenarios · {manifest.arms?.length ?? 0} arms · {manifest.matrix?.length ?? 0} matrix cells
              </Text>
            </VStack>
          </StackItem>
          <Badge variant={statusVariant(run.status)} label={run.status} />
        </HStack>

        {run.status === 'FAILED' && run.error && (
          <Banner status="error" title="Run failed" description={run.error} />
        )}

        <StatGrid>
          <Stat label="Turns" value={turns.length} />
          <Stat label="Votes" value={votes.length} />
          <Stat label="Avg latency" value={averageLatency === null ? 'n/a' : `${averageLatency.toFixed(1)} ms`} />
        </StatGrid>

        {manifest.decision && (
          <Section variant="muted" padding={3}>
            <VStack gap={2}>
              <HStack gap={2} wrap="wrap" align="center">
                <Badge variant={manifest.decision.level === 'basic' ? 'blue' : 'purple'} label={manifest.decision.level} />
                <Badge variant="info" label={manifest.decision.templateId} />
              </HStack>
              <Text>{manifest.decision.question}</Text>
              <Text type="supporting">Guidance: {manifest.decision.reportGuidance}</Text>
              <Text type="supporting">Trusted metrics: {manifest.decision.trustedMetrics.join(', ')}</Text>
            </VStack>
          </Section>
        )}

        {manifest.arms && manifest.arms.length < ALL_ARMS.length && (
          <Banner
            status="warning"
            title="Some arms did not run"
            description="The backend skipped arms that require provider keys missing from this environment."
          />
        )}

        {firstPair ? (
          <Section variant="muted" padding={4}>
            <VStack gap={3}>
              <Text type="large">Blind A/B vote</Text>
              <Text type="supporting">
                {firstPair.scenario}, turn {firstPair.turnIndex}, sample {firstPair.sampleIndex}. Pick the better clip, or mark a tie.
              </Text>
              <HStack gap={3} wrap="wrap" align="start">
                <VStack gap={1}>
                  <Badge variant="blue" label="Clip A" />
                  <audio controls src={api.experimentClipUrl(run.id, firstPair.turnAId)} />
                </VStack>
                <VStack gap={1}>
                  <Badge variant="teal" label="Clip B" />
                  <audio controls src={api.experimentClipUrl(run.id, firstPair.turnBId)} />
                </VStack>
              </HStack>
              <HStack gap={2} wrap="wrap">
                <Button label="A wins" variant="secondary" clickAction={() => vote('A')} />
                <Button label="B wins" variant="secondary" clickAction={() => vote('B')} />
                <Button label="Tie" variant="secondary" clickAction={() => vote('tie')} />
              </HStack>
              {status && <Banner status="success" title={status} isDismissable />}
            </VStack>
          </Section>
        ) : (
          <Banner
            status="info"
            title="No unvoted pair is available"
            description="Run at least two arms for the same scenario and turn, or all available pairs have already been voted."
          />
        )}

        {traceTurn && <TraceTimeline turn={traceTurn} />}

        <ExperimentTable turns={turns} onTrace={setTraceTurnId} />
      </VStack>
    </Section>
  );
}

function TraceTimeline({ turn }: { turn: ExperimentTurnMetric }): JSX.Element {
  const events = parseEvents(turn.events);
  const rows = useMemo<EventRow[]>(() => {
    const firstAt = events[0]?.at ?? 0;
    return events.map((event, index) => ({
      id: `${event.name}-${index}`,
      name: event.name,
      at: new Date(event.at).toLocaleTimeString(),
      offsetMs: event.at - firstAt,
      data: event.data ? JSON.stringify(event.data) : '',
    }));
  }, [events]);

  const metrics = parseMetrics(turn.metrics);

  const columns: TableColumn<EventRow>[] = [
    { key: 'name', header: 'Event', width: proportional(1.5) },
    { key: 'at', header: 'Time', width: pixel(120) },
    {
      key: 'offsetMs',
      header: '+ms',
      width: pixel(84),
      renderCell: (row) => <Text hasTabularNumbers>{row.offsetMs.toFixed(0)}</Text>,
    },
    { key: 'data', header: 'Data', width: proportional(2) },
  ];

  return (
    <Section variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={3} wrap="wrap" align="center">
          <StackItem size="fill">
            <Text type="large">Turn trace</Text>
            <Text type="supporting">
              {turn.scenario} · {turn.arm} · turn {turn.turnIndex} · sample {turn.sampleIndex}
            </Text>
          </StackItem>
          <Badge variant="neutral" label={turn.path} />
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Badge variant="info" label={`E2E ${formatMetric(metrics.e2eLatencyMs)}`} />
          <Badge variant="blue" label={`STT ${formatMetric(metrics.sttLatencyMs)}`} />
          <Badge variant="purple" label={`LLM TTFT ${formatMetric(metrics.llmTtftMs)}`} />
          <Badge variant="teal" label={`TTS TTFB ${formatMetric(metrics.ttsTtfbMs)}`} />
        </HStack>
        {rows.length === 0 ? (
          <EmptyPanel title="No events recorded" description="This turn has metrics but no raw event timeline." />
        ) : (
          <div className="table-region">
            <Table
              data={rows}
              columns={columns}
              idKey="id"
              density="compact"
              dividers="rows"
              textOverflow="truncate"
            />
          </div>
        )}
      </VStack>
    </Section>
  );
}

function ExperimentTable({
  turns,
  onTrace,
}: {
  turns: ExperimentTurnMetric[];
  onTrace: (turnId: string) => void;
}): JSX.Element {
  const rows = useMemo<TurnRow[]>(
    () =>
      turns.map((turn) => ({
        id: turn.id,
        scenario: turn.scenario,
        arm: turn.arm,
        path: turn.path,
        turnIndex: turn.turnIndex,
        sampleIndex: turn.sampleIndex,
        e2eLatencyMs: parseMetrics(turn.metrics).e2eLatencyMs ?? null,
      })),
    [turns],
  );

  const columns: TableColumn<TurnRow>[] = [
    { key: 'scenario', header: 'Scenario', width: proportional(1.4) },
    { key: 'arm', header: 'Arm', width: proportional(1.6) },
    { key: 'path', header: 'Path', width: proportional(1) },
    { key: 'turnIndex', header: 'Turn', width: pixel(72) },
    { key: 'sampleIndex', header: 'Sample', width: pixel(84) },
    {
      key: 'e2eLatencyMs',
      header: 'E2E ms',
      width: pixel(96),
      renderCell: (row) => (
        <Text hasTabularNumbers>{typeof row.e2eLatencyMs === 'number' ? row.e2eLatencyMs.toFixed(1) : 'n/a'}</Text>
      ),
    },
    {
      key: 'id',
      header: '',
      width: pixel(88),
      renderCell: (row) => (
        <Button label="Trace" variant="ghost" clickAction={() => onTrace(row.id)} />
      ),
    },
  ];

  if (rows.length === 0) {
    return (
      <EmptyPanel
        title="No turns recorded yet"
        description="The run has been created, but replay metrics have not landed yet. Refresh in a moment."
      />
    );
  }

  return (
    <div className="table-region">
      <Table
        data={rows}
        columns={columns}
        idKey="id"
        density="compact"
        dividers="grid"
        hasHover
        textOverflow="truncate"
      />
    </div>
  );
}

function findFirstUnvotedPair(
  turns: ExperimentTurnMetric[],
  votes: ExperimentVote[],
): {
  scenario: string;
  turnIndex: number;
  sampleIndex: number;
  armA: string;
  armB: string;
  turnAId: string;
  turnBId: string;
} | null {
  for (const turn of turns) {
    if (!turn.audioPath) continue;
    const match = turns.find(
      (candidate) =>
        candidate.scenario === turn.scenario &&
        candidate.turnIndex === turn.turnIndex &&
        candidate.sampleIndex === turn.sampleIndex &&
        Boolean(candidate.audioPath) &&
        candidate.arm !== turn.arm,
    );
    if (!match) continue;
    const alreadyVoted = votes.some(
      (vote) =>
        vote.scenario === turn.scenario &&
        vote.turnIndex === turn.turnIndex &&
        ((vote.armA === turn.arm && vote.armB === match.arm) ||
          (vote.armA === match.arm && vote.armB === turn.arm)),
    );
    if (alreadyVoted) continue;
    return {
      scenario: turn.scenario,
      turnIndex: turn.turnIndex,
      sampleIndex: turn.sampleIndex,
      armA: turn.arm,
      armB: match.arm,
      turnAId: turn.id,
      turnBId: match.id,
    };
  }
  return null;
}

function parseMetrics(metrics: string): {
  e2eLatencyMs?: number;
  sttLatencyMs?: number;
  llmTtftMs?: number;
  ttsTtfbMs?: number;
} {
  try {
    return JSON.parse(metrics) as {
      e2eLatencyMs?: number;
      sttLatencyMs?: number;
      llmTtftMs?: number;
      ttsTtfbMs?: number;
    };
  } catch (err) {
    return { e2eLatencyMs: undefined };
  }
}

function parseEvents(events: string): MetricEvent[] {
  try {
    const parsed = JSON.parse(events) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isMetricEvent);
  } catch (err) {
    return [];
  }
}

function parseManifest(manifest: string): Manifest {
  try {
    return JSON.parse(manifest) as Manifest;
  } catch (err) {
    return {};
  }
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function isMetricEvent(value: unknown): value is MetricEvent {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as { name?: unknown }).name === 'string' &&
      typeof (value as { at?: unknown }).at === 'number',
  );
}

function formatMetric(value: number | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)} ms` : 'n/a';
}

function statusVariant(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'FAILED') return 'error';
  if (status === 'RUNNING') return 'info';
  return 'neutral';
}
