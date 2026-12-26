import { useEffect, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type LiveResults, type LiveSetup } from '../api/client.js';
import { ErrorBanner, PageHeader } from '../components/ui.js';
import { useLiveCall } from '../live/useLiveCall.js';

// One script for every arm. Free conversation feels natural and compares
// badly, and the pause is the only way anyone sees the face waiting.
const SCRIPT = [
  'Ask what this experiment is for.',
  'Interrupt the answer halfway with a new question.',
  'Say nothing for about ten seconds, and watch the face wait.',
  'Ask it to say a name that is hard to say.',
  'Ask for something it cannot do, like booking a meeting.',
];

const CHECK_LABELS: Record<string, string> = {
  database: 'Database',
  livekit: 'LiveKit',
  brain: 'Shared brain',
  worker: 'Worker',
  voice: 'Voice',
};

function badge(state: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (state === 'ready') return 'success';
  if (state === 'error') return 'error';
  if (state === 'missing' || state === 'missing-keys') return 'warning';
  return 'neutral';
}

function Score({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }): JSX.Element {
  return (
    <Selector
      label={label}
      value={String(value)}
      onChange={(next) => onChange(Number(next ?? 3))}
      options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} of 5` }))}
    />
  );
}

const ms = (value: number | null): string => (value === null ? 'not measured' : `${Math.round(value)} ms`);
const scoreText = (value: number | null): string => (value === null ? 'no rating' : `${value} of 5`);

export function LiveExperimentsPage(): JSX.Element {
  const [setup, setSetup] = useState<LiveSetup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [participant, setParticipant] = useState('');
  const [armId, setArmId] = useState('live-none');
  const [results, setResults] = useState<LiveResults | null>(null);
  const [ratedId, setRatedId] = useState<string | null>(null);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [scores, setScores] = useState({ whole: 3, voice: 3, face: 3, idle: 3, lipSync: 3 });
  const [notes, setNotes] = useState('');
  const [typed, setTyped] = useState('');
  const [textTurns, setTextTurns] = useState<Array<{role:string;content:string}>>([]);
  const [textError, setTextError] = useState<string|null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const live = useLiveCall(videoRef);

  const refresh = async (): Promise<void> => {
    try {
      setSetup(await api.getLiveSetup());
      setResults(await api.getLiveResults().catch(() => null));
      setLoadError(null);
    } catch (err) {
      setLoadError(String(err));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const selected = setup?.arms.find((arm) => arm.id === armId);
  const inCall = ['connecting', 'listening', 'thinking', 'speaking'].includes(live.status);
  const canStart = Boolean(
    setup &&
      selected?.state === 'ready' &&
      participant.trim() &&
      setup.checks.database?.state === 'ready' &&
      setup.checks.livekit?.state === 'ready' &&
      setup.checks.brain?.state === 'ready' &&
      !inCall,
  );
  const readyArms = setup?.arms.filter((arm) => arm.state === 'ready') ?? [];
  const nextArm = readyArms.find((arm) => arm.id !== live.call?.arm);

  const saveRating = async (): Promise<void> => {
    if (!live.call) return;
    try {
      const control = live.call.provider === 'none';
      await api.rateLiveSession(live.call.sessionId, {
        whole: scores.whole, voice: scores.voice,
        face: control ? null : scores.face,
        idle: control ? null : scores.idle,
        lipSync: control ? null : scores.lipSync,
        notes,
      });
      setRatedId(live.call.sessionId);
      setRatingError(null);
      setResults(await api.getLiveResults());
    } catch (err) { setRatingError(String(err)); }
  };

  return (
    <VStack gap={5}>
      <PageHeader
        title="Live avatars"
        description="Talk to one face at a time, with the same brain, voice, and script. Voice only is the control, because it shows what a face costs in delay."
        actions={<Button label="Check setup again" variant="secondary" clickAction={refresh} />}
      />
      <ErrorBanner title="Setup did not load" error={loadError} />
      <Banner
        status="warning"
        title="Keep this deployment private"
        description="There is no login. Anyone who can open this page can spend your provider minutes, although the caps below still apply."
      />

      {setup && (
        <>
          <Section padding={4}>
            <VStack gap={3}>
              <Text type="large">Setup</Text>
              {Object.entries(setup.checks).map(([name, check]) => (
                <HStack key={name} gap={3} align="center" wrap="wrap">
                  <Badge variant={badge(check.state)} label={check.state} />
                  <Text>{CHECK_LABELS[name] ?? name}</Text>
                  <Text type="supporting">{check.detail}</Text>
                </HStack>
              ))}
              <Text type="supporting">
                Worker {setup.agentName}, region {setup.workerRegion}. Video lasts five minutes and audio fifteen, with idle calls ending after a minute. The limits are {setup.limits.dailyCallsPerPerson} a
                day for one person, {setup.limits.dailyCalls} a day in all, and $
                {setup.limits.monthlyBudgetUsd} a month for one provider.
              </Text>
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={3}>
              <Text type="large">Faces</Text>
              {setup.arms.map((arm) => (
                <HStack key={arm.id} gap={3} align="center" wrap="wrap">
                  <Badge variant={badge(arm.state)} label={arm.state} />
                  <Text>{arm.label}</Text>
                  <Text type="supporting">
                    {arm.note} One full call costs at most about ${arm.maxCallUsd.toFixed(2)}.
                    {arm.missing.length ? ` Missing ${arm.missing.join(', ')}.` : ''}
                  </Text>
                  {arm.keyUrl && arm.state !== 'ready' && (
                    <a className="route-link" href={arm.keyUrl} target="_blank" rel="noreferrer">
                      Get a key
                    </a>
                  )}
                </HStack>
              ))}
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={4}>
              <Text type="large">Have one call</Text>
              <TextInput
                label="Your name"
                description="Just a name for the results. There are no accounts."
                value={participant}
                onChange={setParticipant}
                placeholder="James"
                isRequired
              />
              <Selector
                label="Face"
                value={armId}
                onChange={(value) => setArmId(value ?? 'live-none')}
                options={setup.arms
                  .filter((arm) => arm.state === 'ready')
                  .map((arm) => ({ value: arm.id, label: arm.label }))}
              />
              {selected && (
                <Text type="supporting">
                  This call can last {selected.sessionSeconds} seconds, and it ends after a minute of silence and cost at most about $
                  {selected.maxCallUsd.toFixed(2)}. Nothing gets recorded. The transcript and timings stay.
                </Text>
              )}
              <ErrorBanner title="The call did not start" error={live.error} />
              <HStack gap={2} align="center" wrap="wrap">
                {!inCall ? (
                  <>
                  <Button
                    label="Ten-second test"
                    variant="secondary"
                    isDisabled={!canStart}
                    clickAction={() => live.start('live-none', participant.trim(), true)}
                  />
                  <Button
                    label="Start call"
                    isDisabled={!canStart}
                    clickAction={() => live.start(armId, participant.trim())}
                  />
                  </>
                ) : (
                  <><Button label={live.muted ? "Unmute" : "Mute"} variant="secondary" clickAction={live.toggleMute} /><Button label="End call" variant="secondary" clickAction={live.stop} /></>
                )}
                <Badge variant={inCall ? 'success' : 'neutral'} label={live.status} />
                {live.remainingSeconds !== null && <Text>{live.remainingSeconds} seconds left</Text>}
              </HStack>

              <div className="live-stage">
                {/* Captions sit below, so the video never carries the meaning alone. */}
                <video ref={videoRef} autoPlay playsInline className="live-video" />
                {selected?.provider === 'none' && (
                  <Text type="supporting">Voice only, so no face will appear here.</Text>
                )}
              </div>

              <VStack gap={2}>
                <Text type="large">Follow this loosely</Text>
                {SCRIPT.map((line, index) => (
                  <Text key={line}>
                    {index + 1}. {line}
                  </Text>
                ))}
              </VStack>

              <VStack gap={2} aria-live="polite">
                <Text type="large">Captions</Text>
                {live.transcript.length === 0 ? (
                  <Text type="supporting">Words will appear here once someone speaks.</Text>
                ) : (
                  live.transcript.map((turn, index) => (
                    <Text key={`${index}-${turn.text}`}>
                      {turn.role === 'user' ? 'You' : 'Agent'}: {turn.text}
                    </Text>
                  ))
                )}
              </VStack>
              {live.status === 'ended' && live.call && ratedId !== live.call.sessionId && (
                <VStack gap={3}>
                  <Text type="large">Rate it while it's fresh</Text>
                  <ErrorBanner title="The rating did not save" error={ratingError} />
                  <Score label="The whole call" value={scores.whole} onChange={(n) => setScores({ ...scores, whole: n })} />
                  <Score label="The voice" value={scores.voice} onChange={(n) => setScores({ ...scores, voice: n })} />
                  {live.call.provider !== 'none' && (
                    <>
                      <Score label="The face" value={scores.face} onChange={(n) => setScores({ ...scores, face: n })} />
                      <Score label="Lip sync" value={scores.lipSync} onChange={(n) => setScores({ ...scores, lipSync: n })} />
                      <Score label="The face while waiting" value={scores.idle} onChange={(n) => setScores({ ...scores, idle: n })} />
                    </>
                  )}
                  <TextInput label="Notes" value={notes} onChange={setNotes} placeholder="What stood out?" isOptional />
                  <HStack gap={2} wrap="wrap">
                    <Button label="Save rating" clickAction={saveRating} />
                  </HStack>
                </VStack>
              )}
              {live.call && ratedId === live.call.sessionId && (
                <VStack gap={2}>
                  <Banner status="success" title="Rating saved" description="The transcript, timings, and rating are in the database." />
                  {nextArm && (
                    <HStack gap={2} wrap="wrap">
                      <Button label={`Next: ${nextArm.label}`} variant="secondary" clickAction={() => { setArmId(nextArm.id); setNotes(''); }} />
                    </HStack>
                  )}
                </VStack>
              )}
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={3}>
              <Text type="large">No microphone? Type instead</Text>
              <Text type="supporting">Text uses the same brain. It doesn't enter voice results, because typing isn't a voice test.</Text>
              <ErrorBanner title="Text did not work" error={textError} />
              {textTurns.map((t,i)=><Text key={i}>{t.role==='user'?'You':'Agent'}: {t.content}</Text>)}
              <TextInput label="Your message" value={typed} onChange={setTyped} placeholder="What is this experiment for?" isOptional />
              <HStack gap={2}><Button label="Send text" isDisabled={!participant.trim() || !typed.trim()} clickAction={async()=>{
                const messages=[...textTurns,{role:'user',content:typed.trim()}]; setTyped('');
                try { const r=await api.liveText({participant:participant.trim(),messages}); setTextTurns([...messages,{role:'assistant',content:r.text}]); setTextError(null); }
                catch(e){ setTextError(String(e)); }
              }} /></HStack>
            </VStack>
          </Section>
          <Section padding={4}>
            <VStack gap={3}>
              <Text type="large">Results so far</Text>
              <a className="route-link" href={api.liveExportUrl}>Export one file</a>
              {results?.warning && <Text type="supporting">{results.warning}</Text>}
              {results?.winner && <Text>Leading face: {results.winner}. Check the numbers below before you believe it.</Text>}
              {!results?.arms.length && <Text type="supporting">No finished calls yet.</Text>}
              {results?.arms.map((arm) => (
                <VStack key={arm.arm} gap={1} className="row-surface">
                  <Text>{setup.arms.find((a) => a.id === arm.arm)?.label ?? arm.arm}</Text>
                  <Text type="supporting">
                    {arm.calls} calls by {arm.people} {arm.people === 1 ? 'person' : 'people'}, {arm.ratings} rated.
                    Whole call {scoreText(arm.whole)}, voice {scoreText(arm.voice)}
                    {arm.provider !== 'none' ? `, face ${scoreText(arm.face)}, lip sync ${scoreText(arm.lipSync)}, waiting ${scoreText(arm.idle)}` : ' (control, so no face score)'}.
                  </Text>
                  <Text type="supporting">
                    First audio {ms(arm.medianFirstAudioMs)}
                    {arm.provider !== 'none' ? `, first video ${ms(arm.medianFirstVideoMs)}` : ''}, typical call {ms(arm.medianDurationMs)}.
                    Worker region {arm.regions.join(', ')}. Typical reply {ms(arm.medianResponseMs)} after a person stops, turn detection {ms(arm.medianEndOfUtteranceMs)}, model first words {ms(arm.medianLlmTtftMs)}, voice first sound {ms(arm.medianTtsTtfbMs)}. Split turns {arm.splitTurns}, interruptions {arm.interruptions}. Estimated ${arm.estimatedUsd?.toFixed(2) ?? 'pending'}; reserved ${arm.reservedUsd.toFixed(2)} at worst case.
                  </Text>
                </VStack>
              ))}
            </VStack>
          </Section>
        </>
      )}
    </VStack>
  );
}
