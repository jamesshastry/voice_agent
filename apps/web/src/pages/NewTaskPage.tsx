import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useNavigate } from 'react-router-dom';
import { api, type Credentials, type Target } from '../api/client.js';
import { ErrorBanner, LinkButton, PageHeader, Stat, StatGrid } from '../components/ui.js';
import {
  AutomotiveServiceForm,
  emptyAutomotiveDraft,
  type AutomotiveDraft,
} from './AutomotiveServiceForm.js';

type Kind = 'group_coordination' | 'doctor_appointment' | 'automotive_service';

interface ParticipantDraft {
  targetId: string;
  ask: string;
}

export function NewTaskPage(): JSX.Element {
  const nav = useNavigate();
  const [kind, setKind] = useState<Kind>('group_coordination');
  const [people, setPeople] = useState<Target[]>([]);
  const [businesses, setBusinesses] = useState<Target[]>([]);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const conversationIdRef = useRef<string | null>(null);

  // Group-coordination state
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [participants, setParticipants] = useState<ParticipantDraft[]>([]);

  // Doctor-appointment state
  const [businessId, setBusinessId] = useState<string>('');
  const [reason, setReason] = useState('');
  const [windowStart, setWindowStart] = useState('');
  const [windowEnd, setWindowEnd] = useState('');
  const [timeOfDay, setTimeOfDay] = useState<'morning' | 'afternoon' | 'either'>('either');
  const [urgency, setUrgency] = useState<'routine' | 'soon' | 'urgent'>('routine');
  const [providerPref, setProviderPref] = useState('');

  // Automotive-service state
  const [automotive, setAutomotive] = useState<AutomotiveDraft>(emptyAutomotiveDraft);

  useEffect(() => {
    let isActive = true;
    void Promise.all([api.listTargets('person'), api.listTargets('business'), api.me()])
      .then(([nextPeople, nextBusinesses, profile]) => {
        if (!isActive) return;
        setPeople(nextPeople);
        setBusinesses(nextBusinesses);
        setCredentials(profile.credentials);
      })
      .catch((err: unknown) => {
        if (isActive) setError(String(err));
      });
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(
    () => () => {
      dcRef.current?.close();
      pcRef.current?.close();
      micStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (conversationIdRef.current) {
        endConversationQuietly(conversationIdRef.current);
      }
    },
    [],
  );

  const submit = async (): Promise<void> => {
    setError(null);
    setSubmitting(true);
    try {
      if (kind === 'group_coordination') {
        if (!title || !context || participants.length === 0) {
          throw new Error('Fill title, context, and at least one participant');
        }
        const task = await api.createTask({
          kind,
          title,
          context,
          params: {},
          targets: participants.map((p) => ({
            targetId: p.targetId,
            playbookParams: { ask: p.ask },
          })),
        });
        nav(`/tasks/${task.id}`);
      } else if (kind === 'doctor_appointment') {
        if (!businessId || !reason || !windowStart || !windowEnd) {
          throw new Error('Pick a business and fill required fields');
        }
        const task = await api.createTask({
          kind,
          title: title || `Appointment at ${businesses.find((b) => b.id === businessId)?.name ?? ''}`,
          context: reason,
          params: {
            reasonForVisit: reason,
            dateWindow: { start: windowStart, end: windowEnd },
            timeOfDay,
            urgency,
            ...(providerPref ? { providerPreference: providerPref } : {}),
          },
          targets: [{ targetId: businessId, playbookParams: {} }],
        });
        nav(`/tasks/${task.id}`);
      } else {
        const task = await api.createTask(buildAutomotiveTask(automotive));
        nav(`/tasks/${task.id}`);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const applyDraft = (draft: ProposedTaskDraft): void => {
    setKind(draft.kind);
    setTitle(draft.title ?? '');
    setContext(draft.context ?? '');
    if (draft.kind === 'group_coordination') {
      const rows = draft.targets
        .filter((target) => target.targetKind === 'person')
        .map((target) => ({
          targetId: resolveTargetId(target, people),
          ask: stringFromRecord(target.playbookParams, 'ask'),
        }))
        .filter((row) => row.targetId);
      if (rows.length > 0) setParticipants(rows);
    } else if (draft.kind === 'doctor_appointment') {
      const target = draft.targets.find((candidate) => candidate.targetKind === 'business');
      if (target) setBusinessId(resolveTargetId(target, businesses));
      setReason(stringFromRecord(draft.params, 'reasonForVisit') || draft.context || '');
      const dateWindow = recordFromRecord(draft.params, 'dateWindow');
      setWindowStart(stringFromRecord(dateWindow, 'start'));
      setWindowEnd(stringFromRecord(dateWindow, 'end'));
      const nextTimeOfDay = stringFromRecord(draft.params, 'timeOfDay');
      if (nextTimeOfDay === 'morning' || nextTimeOfDay === 'afternoon' || nextTimeOfDay === 'either') {
        setTimeOfDay(nextTimeOfDay);
      }
      const nextUrgency = stringFromRecord(draft.params, 'urgency');
      if (nextUrgency === 'routine' || nextUrgency === 'soon' || nextUrgency === 'urgent') {
        setUrgency(nextUrgency);
      }
      setProviderPref(stringFromRecord(draft.params, 'providerPreference'));
    } else {
      const vehicle = recordFromRecord(draft.params, 'vehicle');
      const dateWindow = recordFromRecord(draft.params, 'dateWindow');
      const mode = stringFromRecord(draft.params, 'mode');
      const resolvedShopIds = draft.targets
        .filter((target) => target.targetKind === 'business')
        .map((target) => resolveTargetId(target, businesses))
        .filter(Boolean);
      setAutomotive({
        ...emptyAutomotiveDraft,
        mode: mode === 'book_appointment' ? 'book_appointment' : 'quote_collection',
        shopIds: resolvedShopIds,
        title: draft.title ?? '',
        vehicleYear: scalarFromRecord(vehicle, 'year'),
        vehicleMake: stringFromRecord(vehicle, 'make'),
        vehicleModel: stringFromRecord(vehicle, 'model'),
        vehicleTrim: stringFromRecord(vehicle, 'trim'),
        mileage: scalarFromRecord(vehicle, 'mileage'),
        vin: stringFromRecord(vehicle, 'vin'),
        serviceRequest:
          stringFromRecord(draft.params, 'serviceRequest') || draft.context || '',
        symptoms: stringFromRecord(draft.params, 'symptoms'),
        drivability: automotiveDrivability(draft.params.drivability),
        windowStart: stringFromRecord(dateWindow, 'start'),
        windowEnd: stringFromRecord(dateWindow, 'end'),
        timeOfDay: automotiveTimeOfDay(draft.params.timeOfDay),
        transportationNeed: automotiveTransportation(draft.params.transportationNeed),
        maxDiagnosticFeeUsd: scalarFromRecord(draft.params, 'maxDiagnosticFeeUsd') || '0',
      });
    }
  };

  const startVoicePrefill = async (): Promise<void> => {
    setVoiceError(null);
    setVoiceStatus('connecting');
    try {
      const conversation = await api.createConversation();
      conversationIdRef.current = conversation.id;
      const { session } = await api.createOrchestratorSession();
      const pc = new RTCPeerConnection();
      const dc = pc.createDataChannel('oai-events');
      const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStream.getTracks().forEach((track) => pc.addTrack(track, micStream));
      pc.ontrack = (event) => {
        if (remoteAudioRef.current) remoteAudioRef.current.srcObject = event.streams[0] ?? null;
      };
      dc.onopen = () => setVoiceStatus('live');
      dc.onmessage = (event) => {
        void persistRealtimeEvent(event.data, conversation.id);
        void handleRealtimeEvent(event.data, dc, applyDraft);
      };

      pcRef.current = pc;
      dcRef.current = dc;
      micStreamRef.current = micStream;

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const response = await fetch(
        `https://api.openai.com/v1/realtime?model=${encodeURIComponent(session.model)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.client_secret.value}`,
            'Content-Type': 'application/sdp',
            'OpenAI-Beta': 'realtime=v1',
          },
          body: offer.sdp,
        },
      );
      if (!response.ok) throw new Error(`Realtime connect failed: ${response.status}`);
      await pc.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    } catch (err) {
      stopVoicePrefill();
      setVoiceError(String(err));
      setVoiceStatus('idle');
    }
  };

  const stopVoicePrefill = (): void => {
    dcRef.current?.close();
    pcRef.current?.close();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    dcRef.current = null;
    pcRef.current = null;
    micStreamRef.current = null;
    const conversationId = conversationIdRef.current;
    conversationIdRef.current = null;
    if (conversationId) endConversationQuietly(conversationId);
    setVoiceStatus('idle');
  };

  return (
    <VStack gap={5}>
      <PageHeader
        title="New task"
        description="Create an outreach task manually or let voice pre-fill the draft for review."
      />

      <StatGrid>
        <Stat label="People available" value={people.length} />
        <Stat label="Businesses available" value={businesses.length} />
        <Stat label="Voice pre-fill" value={voiceStatus} />
      </StatGrid>

      <Section padding={4}>
        <FormLayout>
          <Selector
            label="Task kind"
            value={kind}
            onChange={(value) => setKind(value as Kind)}
            options={[
              { value: 'group_coordination', label: 'Group coordination' },
              { value: 'doctor_appointment', label: 'Doctor appointment' },
              { value: 'automotive_service', label: 'Automotive service' },
            ]}
          />
        </FormLayout>
      </Section>

      {kind === 'group_coordination' ? (
        <GroupCoordinationForm
          title={title}
          setTitle={setTitle}
          context={context}
          setContext={setContext}
          participants={participants}
          setParticipants={setParticipants}
          people={people}
        />
      ) : kind === 'doctor_appointment' ? (
        <DoctorAppointmentForm
          title={title}
          setTitle={setTitle}
          businesses={businesses}
          businessId={businessId}
          setBusinessId={setBusinessId}
          reason={reason}
          setReason={setReason}
          windowStart={windowStart}
          setWindowStart={setWindowStart}
          windowEnd={windowEnd}
          setWindowEnd={setWindowEnd}
          timeOfDay={timeOfDay}
          setTimeOfDay={setTimeOfDay}
          urgency={urgency}
          setUrgency={setUrgency}
          providerPref={providerPref}
          setProviderPref={setProviderPref}
          credentials={credentials}
        />
      ) : (
        <AutomotiveServiceForm
          businesses={businesses}
          draft={automotive}
          onChange={setAutomotive}
        />
      )}

      <ErrorBanner title="Task was not created" error={error} />

      <HStack gap={2}>
        <Button label="Start task" variant="primary" isLoading={submitting} clickAction={submit} />
        <LinkButton to="/" label="Back to tasks" />
      </HStack>

      <Section padding={4}>
        <VStack gap={3}>
          <Text type="large">Voice pre-fill</Text>
          <Text type="supporting">
            Talk to the orchestrator agent. When it has enough information, it fills this form for you to review before starting the task.
          </Text>
          <HStack gap={2} align="center" wrap="wrap">
          {voiceStatus === 'idle' ? (
            <Button label="Start voice" variant="secondary" clickAction={startVoicePrefill} />
          ) : (
            <Button label="Stop voice" variant="secondary" onClick={stopVoicePrefill} />
          )}
            <Text type="supporting">Status: {voiceStatus}</Text>
          </HStack>
          {voiceError && <Banner status="error" title="Voice pre-fill stopped" description={voiceError} />}
          <audio ref={remoteAudioRef} autoPlay />
        </VStack>
      </Section>
    </VStack>
  );
}

interface ProposedTaskDraft {
  kind: Kind;
  title: string;
  context: string;
  params: Record<string, unknown>;
  targets: Array<{
    targetId?: string;
    name: string;
    phoneE164?: string;
    targetKind: 'person' | 'business';
    playbookParams: Record<string, unknown>;
  }>;
}

interface RealtimeToolEvent {
  type: string;
  name?: string;
  call_id?: string;
  arguments?: string;
  transcript?: string;
}

async function persistRealtimeEvent(raw: string, conversationId: string): Promise<void> {
  try {
    const event = JSON.parse(raw) as RealtimeToolEvent;
    if (
      event.type === 'conversation.item.input_audio_transcription.completed' &&
      event.transcript?.trim()
    ) {
      await api.addConversationTurn(conversationId, {
        role: 'user',
        text: event.transcript.trim(),
      });
    } else if (event.type === 'response.audio_transcript.done' && event.transcript?.trim()) {
      await api.addConversationTurn(conversationId, {
        role: 'agent',
        text: event.transcript.trim(),
      });
    } else if (event.type === 'response.function_call_arguments.done' && event.name) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(event.arguments || '{}') as Record<string, unknown>;
      } catch {
        // Preserve the tool name even if the model emitted malformed arguments.
      }
      await api.addConversationTurn(conversationId, {
        role: 'system',
        toolCall: { name: event.name, args },
      });
    }
  } catch (error) {
    console.warn('Failed to persist Realtime conversation event', error);
  }
}

function endConversationQuietly(conversationId: string): void {
  void api
    .endConversation(conversationId)
    .catch((error: unknown) => console.warn('Failed to close Realtime conversation', error));
}

async function handleRealtimeEvent(
  raw: string,
  dc: RTCDataChannel,
  applyDraft: (draft: ProposedTaskDraft) => void,
): Promise<void> {
  const event = JSON.parse(raw) as RealtimeToolEvent;
  if (event.type !== 'response.function_call_arguments.done' || !event.name || !event.call_id) return;

  const args = JSON.parse(event.arguments || '{}') as Record<string, unknown>;
  let output: unknown;
  try {
    switch (event.name) {
      case 'propose_task':
        applyDraft(args as unknown as ProposedTaskDraft);
        output = { acknowledged: true };
        break;
      case 'list_targets':
        output = await api.listTargets(
          args.kind === 'person' || args.kind === 'business' ? args.kind : undefined,
        );
        if (typeof args.query === 'string' && args.query.trim()) {
          const q = args.query.toLowerCase();
          output = (output as Target[]).filter((target) => target.name.toLowerCase().includes(q));
        }
        break;
      case 'get_task_status':
        if (typeof args.taskId === 'string') {
          output = await api.getTask(args.taskId);
        } else {
          const recent = await api.listTasks();
          const query = typeof args.query === 'string' ? args.query.toLowerCase() : '';
          output =
            recent.find((task) => !query || task.title.toLowerCase().includes(query)) ??
            { error: 'No matching task was found' };
        }
        break;
      case 'cancel_task':
        if (typeof args.taskId === 'string') {
          await api.cancelTask(args.taskId);
          output = { cancelled: true };
        } else {
          output = { error: 'taskId is required' };
        }
        break;
      default:
        output = { error: `Unsupported browser tool: ${event.name}` };
    }
  } catch (err) {
    output = { error: String(err) };
  }

  dc.send(
    JSON.stringify({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: event.call_id,
        output: JSON.stringify(output),
      },
    }),
  );
  dc.send(JSON.stringify({ type: 'response.create' }));
}

function resolveTargetId(
  draftTarget: { targetId?: string; name: string; phoneE164?: string },
  candidates: Target[],
): string {
  if (draftTarget.targetId && candidates.some((candidate) => candidate.id === draftTarget.targetId)) {
    return draftTarget.targetId;
  }
  const byPhone = draftTarget.phoneE164
    ? candidates.find((candidate) => candidate.phoneE164 === draftTarget.phoneE164)
    : undefined;
  if (byPhone) return byPhone.id;
  const byName = candidates.find(
    (candidate) => candidate.name.toLowerCase() === draftTarget.name.toLowerCase(),
  );
  return byName?.id ?? '';
}

function stringFromRecord(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function recordFromRecord(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function scalarFromRecord(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function automotiveDrivability(value: unknown): AutomotiveDraft['drivability'] {
  return value === 'drivable' || value === 'limited' || value === 'unsafe' ? value : 'unknown';
}

function automotiveTimeOfDay(value: unknown): AutomotiveDraft['timeOfDay'] {
  return value === 'morning' || value === 'afternoon' ? value : 'either';
}

function automotiveTransportation(value: unknown): AutomotiveDraft['transportationNeed'] {
  return value === 'wait' ||
    value === 'drop_off' ||
    value === 'shuttle' ||
    value === 'loaner'
    ? value
    : 'none';
}

function buildAutomotiveTask(draft: AutomotiveDraft): Parameters<typeof api.createTask>[0] {
  const year = Number(draft.vehicleYear);
  const mileage = draft.mileage.trim() ? Number(draft.mileage) : undefined;
  const maxDiagnosticFeeUsd = Number(draft.maxDiagnosticFeeUsd);
  const requiredText = [draft.vehicleMake, draft.vehicleModel, draft.serviceRequest];

  if (!Number.isInteger(year) || year < 1886 || year > 2100 || requiredText.some((v) => !v.trim())) {
    throw new Error('Fill the vehicle year, make, model, and requested service');
  }
  if (mileage !== undefined && (!Number.isInteger(mileage) || mileage < 0)) {
    throw new Error('Mileage must be a non-negative whole number');
  }
  if (draft.vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(draft.vin.trim().toUpperCase())) {
    throw new Error('VIN must be 17 characters and cannot contain I, O, or Q');
  }
  if (!draft.windowStart || !draft.windowEnd || draft.windowStart > draft.windowEnd) {
    throw new Error('Choose a valid service date window');
  }
  if (!Number.isFinite(maxDiagnosticFeeUsd) || maxDiagnosticFeeUsd < 0) {
    throw new Error('Maximum diagnostic fee must be zero or greater');
  }
  const shopIds = Array.from(new Set(draft.shopIds.filter(Boolean)));
  if (draft.mode === 'quote_collection' && shopIds.length < 2) {
    throw new Error('Choose at least two repair shops to collect quotes');
  }
  if (draft.mode === 'book_appointment' && shopIds.length !== 1) {
    throw new Error('Choose one repair shop for the appointment');
  }

  const vehicleLabel = `${year} ${draft.vehicleMake.trim()} ${draft.vehicleModel.trim()}`;
  const title =
    draft.title.trim() ||
    (draft.mode === 'quote_collection'
      ? `Repair quotes for ${vehicleLabel}`
      : `Service appointment for ${vehicleLabel}`);

  return {
    kind: 'automotive_service',
    title,
    context: draft.serviceRequest.trim(),
    params: {
      mode: draft.mode,
      vehicle: {
        year,
        make: draft.vehicleMake.trim(),
        model: draft.vehicleModel.trim(),
        ...(draft.vehicleTrim.trim() ? { trim: draft.vehicleTrim.trim() } : {}),
        ...(mileage !== undefined ? { mileage } : {}),
        ...(draft.vin.trim() ? { vin: draft.vin.trim().toUpperCase() } : {}),
      },
      serviceRequest: draft.serviceRequest.trim(),
      ...(draft.symptoms.trim() ? { symptoms: draft.symptoms.trim() } : {}),
      drivability: draft.drivability,
      dateWindow: { start: draft.windowStart, end: draft.windowEnd },
      timeOfDay: draft.timeOfDay,
      transportationNeed: draft.transportationNeed,
      maxDiagnosticFeeUsd,
    },
    targets: shopIds.map((targetId) => ({ targetId, playbookParams: {} })),
  };
}

interface GroupProps {
  title: string;
  setTitle: (s: string) => void;
  context: string;
  setContext: (s: string) => void;
  participants: ParticipantDraft[];
  setParticipants: (p: ParticipantDraft[]) => void;
  people: Target[];
}

function GroupCoordinationForm(p: GroupProps): JSX.Element {
  const addRow = (): void =>
    p.setParticipants([...p.participants, { targetId: p.people[0]?.id ?? '', ask: '' }]);
  const removeRow = (i: number): void =>
    p.setParticipants(p.participants.filter((_, j) => j !== i));
  const updateRow = (i: number, patch: Partial<ParticipantDraft>): void =>
    p.setParticipants(p.participants.map((pp, j) => (j === i ? { ...pp, ...patch } : pp)));

  return (
    <Section padding={4}>
      <VStack gap={4}>
        <Text type="large">Event details</Text>
        <FormLayout>
          <TextInput
            label="Title"
            value={p.title}
            onChange={p.setTitle}
            placeholder="Tahoe weekend trip"
            isRequired
          />
          <TextArea
            label="Context"
            description="Include event description, dates, who is involved, and any constraints."
          value={p.context}
            onChange={p.setContext}
          placeholder="Looking for a weekend in June for a 3-day Tahoe trip with Sarah, Mike, and Alex."
          rows={4}
            isRequired
        />
        </FormLayout>

        <Text type="large">Participants and per-person ask</Text>
      {p.participants.length === 0 && (
          <Banner status="warning" title="Add at least one participant" description="Group coordination tasks need at least one person and one ask." />
      )}
      {p.participants.map((row, i) => (
          <Grid key={`${row.targetId}-${i}`} columns={{ minWidth: 220, repeat: 'fit' }} gap={3} align="end">
            <Selector
              label={`Participant ${i + 1}`}
              value={row.targetId}
              onChange={(value) => updateRow(i, { targetId: value })}
              options={p.people.map((person) => ({ value: person.id, label: person.name }))}
              placeholder="Choose a person"
              isRequired
            />
            <TextInput
              label="Ask"
            value={row.ask}
              onChange={(value) => updateRow(i, { ask: value })}
            placeholder="What to ask this person"
              isRequired
          />
            <Button label="Remove" variant="secondary" onClick={() => removeRow(i)} />
          </Grid>
      ))}
        <Button label="Add participant" variant="secondary" onClick={addRow} isDisabled={p.people.length === 0} />
      {p.people.length === 0 && (
          <Banner
            status="warning"
            title="No people available"
            description="Add contacts on the People page before creating a group coordination task."
            endContent={<LinkButton to="/people" label="Open people" />}
          />
      )}
      </VStack>
    </Section>
  );
}

interface DoctorProps {
  title: string;
  setTitle: (s: string) => void;
  businesses: Target[];
  businessId: string;
  setBusinessId: (s: string) => void;
  reason: string;
  setReason: (s: string) => void;
  windowStart: string;
  setWindowStart: (s: string) => void;
  windowEnd: string;
  setWindowEnd: (s: string) => void;
  timeOfDay: 'morning' | 'afternoon' | 'either';
  setTimeOfDay: (s: 'morning' | 'afternoon' | 'either') => void;
  urgency: 'routine' | 'soon' | 'urgent';
  setUrgency: (s: 'routine' | 'soon' | 'urgent') => void;
  providerPref: string;
  setProviderPref: (s: string) => void;
  credentials: Credentials | null;
}

function DoctorAppointmentForm(p: DoctorProps): JSX.Element {
  const missingCredentials = [
    !p.credentials?.dob && 'date of birth',
    !p.credentials?.insuranceProvider && 'insurance provider',
    !p.credentials?.insuranceMemberId && 'insurance member ID',
  ].filter((value): value is string => Boolean(value));

  return (
    <Section padding={4}>
      <VStack gap={4}>
        {missingCredentials.length === 0 ? (
          <Banner
            status="success"
            title="Appointment credentials ready"
            description="Date of birth and insurance details are available to the outreach agent."
            endContent={<LinkButton to="/profile" label="Review profile" />}
          />
        ) : (
          <Banner
            status="warning"
            title="Complete appointment credentials"
            description={`Missing ${missingCredentials.join(', ')}. The agent will not invent or volunteer unavailable information.`}
            endContent={<LinkButton to="/profile" label="Update profile" />}
          />
        )}
        <FormLayout>
          <Selector
            label="Office"
            value={p.businessId}
            onChange={p.setBusinessId}
            options={p.businesses.map((b) => ({ value: b.id, label: `${b.name} — ${b.phoneE164}` }))}
            placeholder="Pick a business"
            hasSearch
            isRequired
          />
        {p.businesses.length === 0 && (
            <Banner
              status="warning"
              title="No businesses available"
              description="Add a business before creating an appointment task."
              endContent={<LinkButton to="/businesses" label="Open businesses" />}
            />
        )}
          <TextInput label="Title" value={p.title} onChange={p.setTitle} isOptional />
          <TextInput
            label="Reason for visit"
          value={p.reason}
            onChange={p.setReason}
          placeholder="Annual physical / sore throat / follow-up"
            isRequired
        />
          <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
            <TextInput
              label="Window start"
              description="YYYY-MM-DD"
              value={p.windowStart}
              onChange={p.setWindowStart}
              placeholder="2026-05-12"
              isRequired
            />
            <TextInput
              label="Window end"
              description="YYYY-MM-DD"
              value={p.windowEnd}
              onChange={p.setWindowEnd}
              placeholder="2026-05-26"
              isRequired
            />
          </Grid>
          <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
            <Selector
              label="Time of day"
              value={p.timeOfDay}
              onChange={(value) => p.setTimeOfDay(value as 'morning' | 'afternoon' | 'either')}
              options={[
                { value: 'either', label: 'Either' },
                { value: 'morning', label: 'Morning' },
                { value: 'afternoon', label: 'Afternoon' },
              ]}
            />
            <Selector
              label="Urgency"
              value={p.urgency}
              onChange={(value) => p.setUrgency(value as 'routine' | 'soon' | 'urgent')}
              options={[
                { value: 'routine', label: 'Routine' },
                { value: 'soon', label: 'Soon, within 1 week' },
                { value: 'urgent', label: 'Urgent, today or tomorrow' },
              ]}
            />
          </Grid>
          <TextInput label="Preferred provider" value={p.providerPref} onChange={p.setProviderPref} isOptional />
        </FormLayout>
      </VStack>
    </Section>
  );
}
