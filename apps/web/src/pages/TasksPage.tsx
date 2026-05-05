import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Task } from '../api/client.js';
import { useEventStream } from '../api/sse.js';

export function TasksPage(): JSX.Element {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTasks(await api.listTasks());
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEventStream(useCallback(() => void refresh(), [refresh]));

  return (
    <div>
      <div className="toolbar">
        <h2>Tasks</h2>
        <span className="spacer" />
        <Link to="/new"><button>+ New task</button></Link>
      </div>

      {error && <div className="card" style={{ color: 'var(--error)' }}>{error}</div>}

      <div className="card">
        {tasks.length === 0 && (
          <div className="row-meta">No tasks yet. Create one to get started.</div>
        )}
        {tasks.map((t) => (
          <div className="list-row" key={t.id}>
            <div>
              <Link to={`/tasks/${t.id}`}>
                <strong>{t.title}</strong>
              </Link>
              <div className="row-meta">
                {t.kind} · created {new Date(t.createdAt).toLocaleString()}
              </div>
              {t.resultSummary && (
                <div className="row-meta" style={{ marginTop: '0.3rem', color: 'var(--text)' }}>
                  {t.resultSummary}
                </div>
              )}
            </div>
            <span className={`status-pill ${pillClass(t.status)}`}>{t.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function pillClass(status: string): string {
  if (status === 'COMPLETED') return 'completed';
  if (status === 'FAILED') return 'failed';
  if (status === 'RUNNING' || status === 'AWAITING_RESPONSES') return 'running';
  return '';
}
