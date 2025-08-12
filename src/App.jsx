import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from 'recharts';

// ENV: Vite exposes variables prefixed with VITE_
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

function nowISO() { return new Date().toISOString(); }

export default function App() {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('feed');
  const [newPrediction, setNewPrediction] = useState({ title: '', description: '', odds: 0.5 });
  const [filter, setFilter] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
    });

    return () => authListener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    fetchPredictions();

    // Realtime subscription to prediction changes
    const predictionSub = supabase
      .channel('public:predictions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'predictions' }, () => {
        fetchPredictions();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(predictionSub);
    };
  }, []);

  async function fetchPredictions() {
    setLoading(true);
    const { data, error } = await supabase
      .from('predictions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) console.error(error);
    else setPredictions(data ?? []);
    setLoading(false);
  }

  async function signIn(email) {
    const { error } = await supabase.auth.signInWithOtp({ email });
    if (error) alert(error.message);
    else alert('Check your email for a magic link to sign in.');
  }

  async function signOut() {
    await supabase.auth.signOut();
    setUser(null);
  }

  async function createPrediction(e) {
    e?.preventDefault();
    if (!user) return alert('Sign in first');
    const { error } = await supabase.from('predictions').insert([{
      author: user.id,
      title: newPrediction.title,
      description: newPrediction.description,
      odds: newPrediction.odds,
    }]);
    if (error) return alert(error.message);
    setNewPrediction({ title: '', description: '', odds: 0.5 });
    fetchPredictions();
  }

  async function toggleFollow(predictionId) {
    if (!user) return alert('Sign in to follow');
    const { data: existing } = await supabase.from('followers').select('*').match({ prediction_id: predictionId, user_id: user.id });
    if (existing?.length) {
      await supabase.from('followers').delete().match({ prediction_id: predictionId, user_id: user.id });
    } else {
      await supabase.from('followers').insert([{ prediction_id: predictionId, user_id: user.id }]);
    }
    fetchPredictions();
  }

  async function updateOdds(predictionId, odds) {
    if (!user) return alert('Sign in to update odds');
    await supabase.from('prediction_history').insert([{ prediction_id: predictionId, user_id: user.id, odds }]);
    await supabase.from('predictions').update({ odds, updated_at: nowISO() }).eq('id', predictionId);
    fetchPredictions();
  }

  async function resolvePrediction(predictionId, outcome) {
    if (!user) return alert('Sign in to resolve');
    await supabase.from('predictions').update({ resolved: true, outcome }).eq('id', predictionId);
    fetchPredictions();
  }

  const visible = predictions.filter(p => p.title?.toLowerCase().includes(filter.toLowerCase()));

  const analytics = useMemo(() => {
    const total = predictions.length;
    const open = predictions.filter(p => !p.resolved).length;
    const resolved = total - open;
    const avgOdds = predictions.reduce((s, p) => s + Number(p.odds || 0), 0) / Math.max(1, total);
    return { total, open, resolved, avgOdds };
  }, [predictions]);

  return (
    <div style={{ padding: 24, background: '#f7fafc', minHeight: '100vh' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h1 style={{ fontSize: 24, fontWeight: 700 }}>Ford's Review Prediction Tracker</h1>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {user ? (
              <>
                <div style={{ fontSize: 14 }}>{user.email}</div>
                <button onClick={signOut} style={{ padding: '6px 10px' }}>Sign out</button>
              </>
            ) : (
              <AuthBox onSignIn={signIn} />
            )}
          </div>
        </header>

        <nav style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          <button onClick={() => setView('feed')} style={{ padding: '8px 12px' }}>{'Feed'}</button>
          <button onClick={() => setView('create')} style={{ padding: '8px 12px' }}>{'Create'}</button>
          <button onClick={() => setView('analytics')} style={{ padding: '8px 12px' }}>{'Analytics'}</button>
        </nav>

        {view === 'feed' && (
          <div style={{ display: 'flex', gap: 24 }}>
            <main style={{ flex: 2 }}>
              <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
                <input placeholder="Filter predictions by title..." value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1, padding: 8 }} />
                <button onClick={() => setFilter('')} style={{ padding: '8px 12px' }}>clear</button>
              </div>

              {loading ? <div>Loading...</div> : visible.map(p => (
                <article key={p.id} style={{ background: '#fff', padding: 16, borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.06)', marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <h3 style={{ fontWeight: 600 }}>{p.title}</h3>
                      <div style={{ fontSize: 12, color: '#718096' }}>by {p.author} • {new Date(p.created_at).toLocaleString()}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 14 }}>Odds: {(Number(p.odds) * 100).toFixed(0)}%</div>
                    </div>
                  </div>
                  <p style={{ marginTop: 8, color: '#4a5568' }}>{p.description}</p>
                  <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                    <button onClick={() => toggleFollow(p.id)} style={{ padding: '8px 10px' }}>Follow</button>
                    {user?.id === p.author && !p.resolved && (
                      <>
                        <button onClick={() => resolvePrediction(p.id, true)} style={{ padding: '8px 10px', background: '#38a169', color: '#fff' }}>Mark True</button>
                        <button onClick={() => resolvePrediction(p.id, false)} style={{ padding: '8px 10px', background: '#2d3748', color: '#fff' }}>Mark False</button>
                      </>
                    )}
                    <button onClick={() => {
                      const newOdds = prompt('Enter new odds (0-1)', String(p.odds));
                      if (newOdds !== null) updateOdds(p.id, Math.max(0, Math.min(1, Number(newOdds))));
                    }} style={{ padding: '8px 10px', background: '#ecc94b' }}>Update Odds</button>
                  </div>
                </article>
              ))}
            </main>

            <aside style={{ flex: 1 }}>
              <div style={{ background: '#fff', padding: 12, borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.06)', marginBottom: 12 }}>
                <h4 style={{ margin: 0, marginBottom: 8 }}>Quick Stats</h4>
                <div style={{ fontSize: 14 }}>Total predictions: {analytics.total}</div>
                <div style={{ fontSize: 14 }}>Open: {analytics.open}</div>
                <div style={{ fontSize: 14 }}>Resolved: {analytics.resolved}</div>
                <div style={{ fontSize: 14 }}>Average odds: {(analytics.avgOdds * 100).toFixed(1)}%</div>
              </div>
            </aside>
          </div>
        )}

        {view === 'create' && (
          <div style={{ background: '#fff', padding: 16, borderRadius: 8 }}>
            <h2>Create prediction</h2>
            <form onSubmit={createPrediction} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label>Title</label>
                <input value={newPrediction.title} onChange={(e) => setNewPrediction({ ...newPrediction, title: e.target.value })} style={{ width: '100%', padding: 8 }} />
              </div>
              <div>
                <label>Description</label>
                <textarea rows={4} value={newPrediction.description} onChange={(e) => setNewPrediction({ ...newPrediction, description: e.target.value })} style={{ width: '100%', padding: 8 }} />
              </div>
              <div>
                <label>Odds (0-1)</label>
                <input type="number" step="0.01" min="0" max="1" value={newPrediction.odds} onChange={(e) => setNewPrediction({ ...newPrediction, odds: Number(e.target.value) })} style={{ width: 120, padding: 8 }} />
              </div>
              <div>
                <button type="submit" style={{ padding: '8px 12px', background: '#3182ce', color: '#fff' }}>Publish</button>
              </div>
            </form>
          </div>
        )}

        {view === 'analytics' && (
          <div style={{ background: '#fff', padding: 16, borderRadius: 8 }}>
            <h2>Analytics</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ padding: 8 }}>
                <h4>(Live) Chart</h4>
                <div style={{ height: 240 }}>
                  <ResponsiveContainer>
                    <LineChart data={[]}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" />
                      <YAxis />
                      <Tooltip />
                      <Line type="monotone" dataKey="avg" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div style={{ padding: 8 }}>
                <h4>Summary</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div style={{ padding: 8, background: '#f7fafc', borderRadius: 6 }}>Total: {analytics.total}</div>
                  <div style={{ padding: 8, background: '#f7fafc', borderRadius: 6 }}>Open: {analytics.open}</div>
                  <div style={{ padding: 8, background: '#f7fafc', borderRadius: 6 }}>Resolved: {analytics.resolved}</div>
                  <div style={{ padding: 8, background: '#f7fafc', borderRadius: 6 }}>Avg Odds: {(analytics.avgOdds * 100).toFixed(1)}%</div>
                </div>
              </div>
            </div>
          </div>
        )}

        <footer style={{ marginTop: 20, fontSize: 12, color: '#718096' }}>Powered by Supabase</footer>
      </div>
    </div>
  );
}

function AuthBox({ onSignIn }) {
  const [email, setEmail] = useState('');
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" style={{ padding: 8 }} />
      <button onClick={() => onSignIn(email)} style={{ background: '#3182ce', color: '#fff', padding: '6px 10px' }}>Sign in</button>
    </div>
  );
}
