import { useEffect, useState } from 'react';
import { api, type Target } from '../api/client.js';

export function BusinessesPage(): JSX.Element {
  const [targets, setTargets] = useState<Target[]>([]);
  const [editing, setEditing] = useState<Partial<Target> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    try {
      setTargets(await api.listTargets('business'));
    } catch (e) {
      setError(String(e));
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
    if (!confirm('Delete this business?')) return;
    await api.deleteTarget(id);
    await load();
  };

  return (
    <div>
      <div className="toolbar">
        <h2>Businesses</h2>
        <span className="spacer" />
        <button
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
        >
          + Add business
        </button>
      </div>

      {error && <div className="card" style={{ color: 'var(--error)' }}>{error}</div>}

      <div className="card">
        {targets.length === 0 && (
          <div className="row-meta">No businesses yet. Add a doctor's office, etc.</div>
        )}
        {targets.map((t) => (
          <div className="list-row" key={t.id}>
            <div>
              <div>{t.name}</div>
              <div className="row-meta">
                {t.phoneE164}
                {t.hours ? ` · ${t.hours}` : ''}
                {t.ivrHints ? ` · IVR: ${t.ivrHints}` : ''}
              </div>
            </div>
            <div>
              <button className="secondary" onClick={() => setEditing(t)}>Edit</button>{' '}
              <button className="danger" onClick={() => void remove(t.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <div className="card">
          <h3>{editing.id ? 'Edit business' : 'New business'}</h3>
          <div className="field">
            <label>Name (e.g. "Dr. Lee's office")</label>
            <input
              value={editing.name ?? ''}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Phone (E.164)</label>
            <input
              value={editing.phoneE164 ?? ''}
              onChange={(e) => setEditing({ ...editing, phoneE164: e.target.value })}
            />
          </div>
          <div className="field">
            <label>IVR hints (free text — e.g. "press 2 for appointments")</label>
            <input
              value={editing.ivrHints ?? ''}
              onChange={(e) => setEditing({ ...editing, ivrHints: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Hours (free text)</label>
            <input
              value={editing.hours ?? ''}
              onChange={(e) => setEditing({ ...editing, hours: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Notes</label>
            <textarea
              value={editing.notes ?? ''}
              onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
            />
          </div>
          <button onClick={() => void save()}>Save</button>{' '}
          <button className="secondary" onClick={() => setEditing(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
