'use client';
// app/scan/ListDrawer.tsx
import { useState, useEffect, useCallback } from 'react';

interface StatsEntry {
  participantId: string;
  name: string;
  teamName: string;
  role: string;
  checkedIn: boolean;
  checkedInAt: string;
  meals: boolean[];
}

interface Props {
  onClose: () => void;
}

export function ListDrawer({ onClose }: Props) {
  const [list, setList] = useState<StatsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'present' | 'absent'>('all');

  const fetchList = useCallback(async () => {
    try {
      const res = await fetch('/api/stats?list=1');
      if (res.ok) {
        const data = await res.json();
        setList(data.list ?? []);
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchList();
    const t = setInterval(fetchList, 15000);
    return () => clearInterval(t);
  }, [fetchList]);

  const filtered = list.filter(p => {
    if (filter === 'present' && !p.checkedIn) return false;
    if (filter === 'absent' && p.checkedIn) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.teamName.toLowerCase().includes(q) ||
        p.participantId.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={onClose}>
      <div
        className="bg-white w-full max-w-[600px] max-h-[85vh] rounded-t-2xl flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <h2 className="font-semibold text-[#243B42]">Participant List ({filtered.length})</h2>
          <button
            onClick={onClose}
            aria-label="Close list"
            className="p-2 rounded-lg hover:bg-gray-100"
            style={{ minHeight: 44, minWidth: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="p-4 flex gap-2 border-b border-gray-100">
          <input
            className="field-input flex-1"
            placeholder="Search name, team, or ID…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>

        <div className="flex gap-2 px-4 py-2 border-b border-gray-100">
          {(['all', 'present', 'absent'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-4 rounded-full text-xs font-medium transition-colors ${
                filter === f ? 'bg-[#243B42] text-white' : 'bg-gray-100 text-gray-600'
              }`}
              style={{ minHeight: 44 }}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto flex-1">
          {loading ? (
            <div className="p-8 text-center text-gray-400">Loading…</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-gray-400">No results</div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map(p => (
                <div key={p.participantId} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">{p.name}</span>
                      {p.checkedIn && (
                        <span className="text-green-600 text-xs">✓ {p.checkedInAt?.slice(11, 16)}</span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500">{p.teamName} · {p.participantId}</div>
                  </div>
                  <div className="flex gap-1">
                    {p.meals.map((m, i) => (
                      <div
                        key={i}
                        title={`B${i + 1}`}
                        className="w-5 h-5 rounded-full text-center font-medium"
                        style={{
                          background: m ? '#16A34A' : '#E5E7EB',
                          fontSize: 9,
                          lineHeight: '20px',
                          color: m ? 'white' : '#6B7280',
                        }}
                      >
                        {i + 1}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
