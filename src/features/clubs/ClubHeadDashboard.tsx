import { useEffect, useState } from 'react';
import { clubHeadApi } from '../../services/api';

export default function ClubHeadDashboard({ student, onLogout }: { student: any; onLogout: () => void }) {
  const [data, setData] = useState<{ club: any; members: any[]; announcements: any[]; events: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [announcement, setAnnouncement] = useState({ title: '', body: '' });
  const [event, setEvent] = useState({ title: '', description: '', venue: '', startTime: '', maxCapacity: 100 });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setData(await clubHeadApi.dashboard());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const publishAnnouncement = async () => {
    try {
      await clubHeadApi.createAnnouncement(announcement);
      setAnnouncement({ title: '', body: '' });
      setNotice('Announcement published.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const createEvent = async () => {
    try {
      await clubHeadApi.createEvent(event);
      setEvent({ title: '', description: '', venue: '', startTime: '', maxCapacity: 100 });
      setNotice('Event created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (loading) return <div className="boot-screen">Loading club dashboard...</div>;
  if (!data) return <div className="boot-screen">{error || 'No assigned club.'}<button onClick={onLogout}>Log out</button></div>;

  return (
    <main className="page" style={{ minHeight: '100vh', width: '100%', maxWidth: 1200, margin: '0 auto', padding: 24 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div><p className="eyebrow">CLUB HEAD CONTROL</p><h1>{data.club.name}</h1><p>{student.name}</p></div>
        <button onClick={onLogout}>Logout</button>
      </header>
      {error && <p style={{ color: '#a83f35' }}>{error}</p>}
      {notice && <p style={{ color: '#176b5a' }}>{notice}</p>}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 16 }}>
        <article style={{ border: '1px solid var(--line)', padding: 16, borderRadius: 8 }}>
          <h2>Club Profile</h2>
          <textarea defaultValue={data.club.description} onBlur={(e) => clubHeadApi.updateClub({ description: e.target.value }).catch((err) => setError(err.message))} />
          <input defaultValue={data.club.logo || ''} placeholder="Logo URL" onBlur={(e) => clubHeadApi.updateClub({ logo: e.target.value }).catch((err) => setError(err.message))} />
          <input defaultValue={data.club.banner || ''} placeholder="Cover image URL" onBlur={(e) => clubHeadApi.updateClub({ banner: e.target.value }).catch((err) => setError(err.message))} />
        </article>

        <article style={{ border: '1px solid var(--line)', padding: 16, borderRadius: 8 }}>
          <h2>Publish Announcement</h2>
          <input value={announcement.title} placeholder="Title" onChange={(e) => setAnnouncement({ ...announcement, title: e.target.value })} />
          <textarea value={announcement.body} placeholder="Announcement" onChange={(e) => setAnnouncement({ ...announcement, body: e.target.value })} />
          <button className="primary" onClick={publishAnnouncement}>Publish</button>
        </article>

        <article style={{ border: '1px solid var(--line)', padding: 16, borderRadius: 8 }}>
          <h2>Create Event</h2>
          <input value={event.title} placeholder="Title" onChange={(e) => setEvent({ ...event, title: e.target.value })} />
          <textarea value={event.description} placeholder="Description" onChange={(e) => setEvent({ ...event, description: e.target.value })} />
          <input value={event.venue} placeholder="Venue" onChange={(e) => setEvent({ ...event, venue: e.target.value })} />
          <input type="datetime-local" value={event.startTime} onChange={(e) => setEvent({ ...event, startTime: e.target.value })} />
          <input type="number" min="1" value={event.maxCapacity} onChange={(e) => setEvent({ ...event, maxCapacity: Number(e.target.value) })} />
          <button className="primary" onClick={createEvent}>Create</button>
        </article>
      </section>

      <section style={{ marginTop: 24 }}>
        <h2>Members ({data.members.length})</h2>
        {data.members.map((member) => (
          <div key={member._id} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--line)', padding: 10 }}>
            <span>{member.userId?.name || 'Unknown'} · {member.status}</span>
            <button onClick={async () => {
              await clubHeadApi.updateMember(member._id, member.status === 'ACTIVE' ? 'LEFT' : 'ACTIVE');
              await load();
            }}>{member.status === 'ACTIVE' ? 'Remove' : 'Restore'}</button>
          </div>
        ))}
      </section>

      <section style={{ marginTop: 24 }}>
        <h2>Events</h2>
        {data.events.map((item) => (
          <div key={item._id} style={{ borderBottom: '1px solid var(--line)', padding: 10 }}>
            <b>{item.title}</b> — {item.status} · {item.registeredCount}/{item.maxCapacity}
            {item.status !== 'CANCELLED' && <button style={{ marginLeft: 12 }} onClick={async () => { await clubHeadApi.cancelEvent(item._id); await load(); }}>Cancel</button>}
          </div>
        ))}
      </section>
    </main>
  );
}
