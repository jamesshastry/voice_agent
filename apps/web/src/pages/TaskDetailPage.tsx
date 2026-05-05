import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type Task, type TaskTargetWithTarget } from '../api/client.js';
import { useEventStream } from '../api/sse.js';

export function TaskDetailPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      setTask(await api.getTask(id));
    } catch (e) {
      setError(String(e));
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEventStream(useCallback(() => void refresh(), [refresh]));

  if (!task) return <div>{error ?? 'Loading…'}</div>;

  const isCancellable = task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && task.status !== 'FAILED';

  return (
    <div>
      <div className="toolbar">
        <h2>{task.title}</h2>
        <span className={`status-pill ${pillClass(task.status)}`}>{task.status}</span>
        <span className="spacer" />
        <Link to="/"><button className="secondary">← Back</button></Link>
        {isCancellable && (
          <button
            className="danger"
            onClick={async () => {
              if (!confirm('Cancel this task?')) return;
              await api.cancelTask(task.id);
              await refresh();
            }}
          >
            Cancel
          </button>
        )}
      </div>

      <div className="card">
        <div className="row-meta">Kind: {task.kind}</div>
        <div className="row-meta">Created: {new Date(task.createdAt).toLocaleString()}</div>
        <div className="row-meta">Timeout at: {new Date(task.timeoutAt).toLocaleString()}</div>
        {task.context && (
          <p style={{ marginTop: '0.7rem' }}>{task.context}</p>
        )}
        {task.resultSummary && (
          <div className="card" style={{ background: 'var(--bg)', marginTop: '0.7rem' }}>
            <strong>Summary</strong>
            <p style={{ marginTop: '0.4rem' }}>{task.resultSummary}</p>
          </div>
        )}
      </div>

      <h3>Targets</h3>
      <div className="card">
        {(task.targets ?? []).map((tt) => (
          <TargetRow key={tt.id} tt={tt} />
        ))}
      </div>
    </div>
  );
}

function TargetRow({ tt }: { tt: TaskTargetWithTarget }): JSX.Element {
  let ask: string | undefined;
  try {
    const params = JSON.parse(tt.playbookParams) as { ask?: string };
    ask = params.ask;
  } catch {
    // not a group_coordination task — no ask
  }
  return (
    <div className="list-row">
      <div>
        <div>
          <strong>{tt.target.name}</strong>{' '}
          <span className="row-meta">({tt.target.kind} · {tt.target.phoneE164})</span>
        </div>
        {ask && <div className="row-meta">Ask: {ask}</div>}
        <div className="row-meta">
          {tt.attemptCount} attempt{tt.attemptCount === 1 ? '' : 's'}
          {tt.responses && tt.responses.length > 0 && ` · ${tt.responses.length} response(s)`}
        </div>
      </div>
      <span className={`status-pill ${pillClass(tt.status)}`}>{tt.status}</span>
    </div>
  );
}

function pillClass(status: string): string {
  if (status === 'COMPLETED' || status === 'RESPONDED') return 'completed';
  if (status === 'FAILED' || status === 'UNREACHABLE' || status === 'OPTED_OUT') return 'failed';
  if (status === 'RUNNING' || status === 'AWAITING_RESPONSES' || status === 'CONTACTING') return 'running';
  return '';
}
