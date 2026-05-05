import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Target } from '../api/client.js';

type Kind = 'group_coordination' | 'doctor_appointment';

interface ParticipantDraft {
  targetId: string;
  ask: string;
}

export function NewTaskPage(): JSX.Element {
  const nav = useNavigate();
  const [kind, setKind] = useState<Kind>('group_coordination');
  const [people, setPeople] = useState<Target[]>([]);
  const [businesses, setBusinesses] = useState<Target[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  useEffect(() => {
    void api.listTargets('person').then(setPeople);
    void api.listTargets('business').then(setBusinesses);
  }, []);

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
      } else {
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
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <h2>New task</h2>

      <div className="card">
        <div className="field">
          <label>Task kind</label>
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="group_coordination">Group coordination</option>
            <option value="doctor_appointment">Doctor appointment</option>
          </select>
        </div>
      </div>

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
      ) : (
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
        />
      )}

      {error && <div className="card" style={{ color: 'var(--error)' }}>{error}</div>}

      <div className="toolbar">
        <button onClick={() => void submit()} disabled={submitting}>
          {submitting ? 'Creating…' : 'Start task'}
        </button>
      </div>

      <div className="card" style={{ marginTop: '2rem' }}>
        <h3>🎙️ Voice pre-fill (coming soon)</h3>
        <div className="row-meta">
          You'll be able to talk to the orchestrator agent and have this form
          populated automatically. Stub for now — uses{' '}
          <code>POST /api/sessions/orchestrator</code> + WebRTC to OpenAI.
        </div>
      </div>
    </div>
  );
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
    <div className="card">
      <h3>Event details</h3>
      <div className="field">
        <label>Title</label>
        <input value={p.title} onChange={(e) => p.setTitle(e.target.value)} placeholder="Tahoe weekend trip" />
      </div>
      <div className="field">
        <label>Context (event description, dates, who, etc.)</label>
        <textarea
          value={p.context}
          onChange={(e) => p.setContext(e.target.value)}
          placeholder="Looking for a weekend in June for a 3-day Tahoe trip with Sarah, Mike, and Alex."
          rows={4}
        />
      </div>

      <h3>Participants & per-person ask</h3>
      {p.participants.length === 0 && (
        <div className="row-meta" style={{ marginBottom: '1rem' }}>
          No participants yet. Add at least one.
        </div>
      )}
      {p.participants.map((row, i) => (
        <div key={i} className="field" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: '0.5rem' }}>
          <select value={row.targetId} onChange={(e) => updateRow(i, { targetId: e.target.value })}>
            {p.people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <input
            value={row.ask}
            onChange={(e) => updateRow(i, { ask: e.target.value })}
            placeholder="What to ask this person"
          />
          <button className="secondary" onClick={() => removeRow(i)}>×</button>
        </div>
      ))}
      <button className="secondary" onClick={addRow} disabled={p.people.length === 0}>
        + Add participant
      </button>
      {p.people.length === 0 && (
        <div className="row-meta" style={{ marginTop: '0.5rem' }}>
          You have no people yet — add some on the People page first.
        </div>
      )}
    </div>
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
}

function DoctorAppointmentForm(p: DoctorProps): JSX.Element {
  return (
    <div className="card">
      <div className="field">
        <label>Office</label>
        <select value={p.businessId} onChange={(e) => p.setBusinessId(e.target.value)}>
          <option value="">— pick a business —</option>
          {p.businesses.map((b) => (
            <option key={b.id} value={b.id}>{b.name} — {b.phoneE164}</option>
          ))}
        </select>
        {p.businesses.length === 0 && (
          <div className="row-meta" style={{ marginTop: '0.5rem' }}>
            No businesses yet — add one on the Businesses page first.
          </div>
        )}
      </div>
      <div className="field">
        <label>Title (optional)</label>
        <input value={p.title} onChange={(e) => p.setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label>Reason for visit</label>
        <input
          value={p.reason}
          onChange={(e) => p.setReason(e.target.value)}
          placeholder="Annual physical / sore throat / follow-up"
        />
      </div>
      <div className="field" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <div>
          <label>Window start (YYYY-MM-DD)</label>
          <input value={p.windowStart} onChange={(e) => p.setWindowStart(e.target.value)} placeholder="2026-05-12" />
        </div>
        <div>
          <label>Window end (YYYY-MM-DD)</label>
          <input value={p.windowEnd} onChange={(e) => p.setWindowEnd(e.target.value)} placeholder="2026-05-26" />
        </div>
      </div>
      <div className="field" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <div>
          <label>Time of day</label>
          <select
            value={p.timeOfDay}
            onChange={(e) => p.setTimeOfDay(e.target.value as 'morning' | 'afternoon' | 'either')}
          >
            <option value="either">Either</option>
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
          </select>
        </div>
        <div>
          <label>Urgency</label>
          <select
            value={p.urgency}
            onChange={(e) => p.setUrgency(e.target.value as 'routine' | 'soon' | 'urgent')}
          >
            <option value="routine">Routine</option>
            <option value="soon">Soon (within 1 week)</option>
            <option value="urgent">Urgent (today/tomorrow)</option>
          </select>
        </div>
      </div>
      <div className="field">
        <label>Preferred provider (optional)</label>
        <input value={p.providerPref} onChange={(e) => p.setProviderPref(e.target.value)} />
      </div>
    </div>
  );
}
