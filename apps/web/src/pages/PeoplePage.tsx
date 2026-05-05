import { useEffect, useState } from 'react';
import { api, type Target } from '../api/client.js';

export function PeoplePage(): JSX.Element {
  const [targets, setTargets] = useState<Target[]>([]);
  const [editing, setEditing] = useState<Partial<Target> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    try {
      setTargets(await api.listTargets('person'));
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
          kind: 'person',
          name: editing.name ?? '',
          phoneE164: editing.phoneE164 ?? '',
          email: editing.email ?? null,
          ivrHints: null,
          hours: null,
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
    if (!confirm('Delete this contact?')) return;
    await api.deleteTarget(id);
    await load();
  };

  return (
    <div>
      <div className="toolbar">
        <h2>People</h2>
        <span className="spacer" />
        <button
          onClick={() => setEditing({ kind: 'person', name: '', phoneE164: '+1', email: '' })}
        >
          + Add person
        </button>
      </div>

      {error && <div className="card" style={{ color: 'var(--error)' }}>{error}</div>}

      <div className="card">
        {targets.length === 0 && <div className="row-meta">No people yet. Add one to get started.</div>}
        {targets.map((t) => (
          <div className="list-row" key={t.id}>
            <div>
              <div>{t.name}</div>
              <div className="row-meta">
                {t.phoneE164}
                {t.email ? ` · ${t.email}` : ''}
                {t.notes ? ` · ${t.notes}` : ''}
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
          <h3>{editing.id ? 'Edit person' : 'New person'}</h3>
          <div className="field">
            <label>Name</label>
            <input
              value={editing.name ?? ''}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Phone (E.164, e.g. +15551234567)</label>
            <input
              value={editing.phoneE164 ?? ''}
              onChange={(e) => setEditing({ ...editing, phoneE164: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Email (optional)</label>
            <input
              value={editing.email ?? ''}
              onChange={(e) => setEditing({ ...editing, email: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Notes (optional)</label>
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
