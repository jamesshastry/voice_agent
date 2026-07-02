import { useEffect, useState } from 'react';
import { api, type ExperimentRun } from '../api/client.js';

export function ExperimentsPage(): JSX.Element {
  const [runs, setRuns] = useState<ExperimentRun[]>([]);
  const [selected, setSelected] = useState<ExperimentRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [name, setName] = useState('');
  const [sampleSize, setSampleSize] = useState(20);

  useEffect(() => {
    void refreshRuns();
  }, []);

  const refreshRuns = async (): Promise<void> => {
    setRuns(await api.listExperimentRuns());
  };

  const startRun = async (): Promise<void> => {
    setError(null);
    setStarting(true);
    try {
      const run = await api.startExperimentRun({
        name: name.trim() || undefined,
        sampleSize,
      });
      await refreshRuns();
      setSelected(await api.getExperimentRun(run.id));
    } catch (err) {
      setError(String(err));
    } finally {
      setStarting(false);
    }
  };

  const open = async (id: string): Promise<void> => {
    setSelected(await api.getExperimentRun(id));
  };

  return (
    <div>
      <h2>Experiments</h2>
      {error && <div className="card" style={{ color: 'var(--error)' }}>{error}</div>}
      <div className="card">
        <h3>Start replay experiment</h3>
        <div className="field">
          <label>Run name</label>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="voice experiment"
          />
        </div>
        <div className="field">
          <label>Usable samples per turn</label>
          <input
            type="number"
            min={1}
            max={50}
            value={sampleSize}
            onChange={(event) => setSampleSize(Number.parseInt(event.target.value, 10) || 1)}
          />
          <div className="row-meta">
            The runner collects one extra warm-up sample and discards it.
          </div>
        </div>
        <div className="toolbar">
          <button onClick={() => void startRun()} disabled={starting}>
            {starting ? 'Starting...' : 'Start anchor matrix'}
          </button>
          <button className="secondary" onClick={() => void refreshRuns()}>
            Refresh
          </button>
        </div>
        <div className="row-meta">
          Uses the default anchor scenarios and all configured arms. Arms missing
          optional provider keys are skipped by the server.
        </div>
      </div>
      <div className="card">
        <h3>Runs</h3>
        {runs.length === 0 && <div className="row-meta">No experiment runs yet.</div>}
        {runs.map((run) => (
          <div key={run.id} className="row">
            <div>
              <strong>{run.name}</strong>
              <div className="row-meta">
                {run.mode} · {run._count?.turns ?? 0} turns · {run._count?.votes ?? 0} votes
              </div>
            </div>
            <button className="secondary" onClick={() => void open(run.id)}>Open</button>
          </div>
        ))}
      </div>
      {selected && <RunDetail run={selected} />}
    </div>
  );
}

function RunDetail({ run }: { run: ExperimentRun }): JSX.Element {
  const turns = run.turns ?? [];
  const firstPair = findFirstPair(turns);
  const [status, setStatus] = useState<string | null>(null);

  const vote = async (winner: 'A' | 'B' | 'tie'): Promise<void> => {
    if (!firstPair) return;
    await api.voteOnExperimentClip(run.id, {
      scenario: firstPair.scenario,
      turnIndex: firstPair.turnIndex,
      armA: firstPair.armA,
      armB: firstPair.armB,
      winner,
    });
    setStatus('Vote saved');
  };

  return (
    <div className="card" style={{ marginTop: '1rem' }}>
      <h3>{run.name}</h3>
      <ExperimentTable turns={turns} />
      {firstPair && (
        <div style={{ marginTop: '1rem' }}>
          <h3>Blind A/B vote</h3>
          <div className="row-meta">
            {firstPair.scenario}, turn {firstPair.turnIndex}
          </div>
          <div className="toolbar">
            <button className="secondary" onClick={() => void vote('A')}>A wins</button>
            <button className="secondary" onClick={() => void vote('B')}>B wins</button>
            <button className="secondary" onClick={() => void vote('tie')}>Tie</button>
          </div>
          {status && <div className="row-meta">{status}</div>}
        </div>
      )}
    </div>
  );
}

function ExperimentTable({ turns }: { turns: NonNullable<ExperimentRun['turns']> }): JSX.Element {
  return (
    <table>
      <thead>
        <tr>
          <th>Scenario</th>
          <th>Arm</th>
          <th>Path</th>
          <th>Turn</th>
          <th>E2E ms</th>
        </tr>
      </thead>
      <tbody>
        {turns.map((turn) => {
          const metrics = JSON.parse(turn.metrics) as { e2eLatencyMs?: number };
          return (
            <tr key={turn.id}>
              <td>{turn.scenario}</td>
              <td>{turn.arm}</td>
              <td>{turn.path}</td>
              <td>{turn.turnIndex}</td>
              <td>{metrics.e2eLatencyMs?.toFixed(1) ?? 'n/a'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function findFirstPair(turns: NonNullable<ExperimentRun['turns']>):
  | { scenario: string; turnIndex: number; armA: string; armB: string }
  | null {
  for (const turn of turns) {
    const match = turns.find(
      (candidate) =>
        candidate.scenario === turn.scenario &&
        candidate.turnIndex === turn.turnIndex &&
        candidate.arm !== turn.arm,
    );
    if (match) {
      return {
        scenario: turn.scenario,
        turnIndex: turn.turnIndex,
        armA: turn.arm,
        armB: match.arm,
      };
    }
  }
  return null;
}
