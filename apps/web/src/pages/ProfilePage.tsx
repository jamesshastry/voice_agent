import { useEffect, useState } from 'react';
import { api, type Credentials, type User } from '../api/client.js';

export function ProfilePage(): JSX.Element {
  const [user, setUser] = useState<User | null>(null);
  const [creds, setCreds] = useState<Credentials>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void api.me().then(({ user, credentials }) => {
      setUser(user);
      setCreds(credentials ?? {});
    });
  }, []);

  const save = async (): Promise<void> => {
    await api.updateCredentials(creds);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (!user) return <div>Loading…</div>;

  return (
    <div>
      <h2>My profile</h2>
      <div className="card">
        <div className="field">
          <label>Name</label>
          <input value={user.name} disabled />
        </div>
        <div className="field">
          <label>Phone</label>
          <input value={user.phoneE164} disabled />
        </div>
        <div className="row-meta">
          v1: name and phone are seeded from .env. Multi-user editing comes in v2.
        </div>
      </div>

      <h3>Credentials vault</h3>
      <div className="card">
        <div className="row-meta" style={{ marginBottom: '1rem' }}>
          Used by playbooks like doctor_appointment when offices ask for them on calls.
          Plain storage in v1; encrypted at rest in v2.
        </div>
        <div className="field">
          <label>Date of birth (ISO, e.g. 1990-04-15)</label>
          <input value={creds.dob ?? ''} onChange={(e) => setCreds({ ...creds, dob: e.target.value })} />
        </div>
        <div className="field">
          <label>Insurance provider</label>
          <input
            value={creds.insuranceProvider ?? ''}
            onChange={(e) => setCreds({ ...creds, insuranceProvider: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Insurance member ID</label>
          <input
            value={creds.insuranceMemberId ?? ''}
            onChange={(e) => setCreds({ ...creds, insuranceMemberId: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Default reason for visit</label>
          <input
            value={creds.defaultReasonForVisit ?? ''}
            onChange={(e) => setCreds({ ...creds, defaultReasonForVisit: e.target.value })}
          />
        </div>
        <button onClick={() => void save()}>Save</button>
        {saved && <span style={{ marginLeft: '1rem', color: 'var(--accent-2)' }}>Saved ✓</span>}
      </div>
    </div>
  );
}
