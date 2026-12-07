import React, { useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { useData, rupees } from './session';
import { Head, State } from './ui';
export default function Analytics({ compact = false }) {
  const [period, setPeriod] = useState('week'),
    record = useData('/analytics?period=' + period);
  return (
    <section className="analytics">
      {compact ? <h2>Performance</h2> : <Head title="Studio analytics" />}
      <div className="pills">
        {['day', 'week', 'month'].map((p) => (
          <button key={p} className={period === p ? 'selected' : ''} onClick={() => setPeriod(p)}>
            {p === 'day' ? 'Today' : p === 'week' ? 'Last 7 days' : 'Last 30 days'}
          </button>
        ))}
      </div>
      <State record={record}>
        {(d) => {
          const t = d.total[0] || {};
          return (
            <>
              <div className="stats">
                {[
                  ['Revenue', rupees(t.revenue)],
                  ['Booked', t.booked || 0],
                  ['Completed', t.completed || 0],
                  ['Cancelled', t.cancelled || 0],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <div className="panel">
                <h3>Revenue by day</h3>
                {d.days.length ? (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={d.days.map((row) => ({ ...row, amount: row.revenue / 100 }))}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="_id" tickFormatter={(s) => s.slice(5)} fontSize={12} />
                      <YAxis fontSize={11} />
                      <Tooltip formatter={(v) => rupees(v * 100)} />
                      <Bar dataKey="amount" name="Revenue" fill="#688673" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="state">No activity for this period.</p>
                )}
              </div>
              {!compact && (
                <div className="two">
                  {[
                    ['Popular services', d.services],
                    ['Employee performance', d.employees],
                  ].map(([label, rows]) => (
                    <section className="panel" key={label}>
                      <h3>{label}</h3>
                      {rows.length ? (
                        rows.map((r) => (
                          <div className="record" key={r._id}>
                            <strong>{r.name}</strong>
                            <span>
                              {r.booked} booked · {r.completed} completed
                            </span>
                          </div>
                        ))
                      ) : (
                        <p>No records for this period.</p>
                      )}
                    </section>
                  ))}
                </div>
              )}
            </>
          );
        }}
      </State>
    </section>
  );
}
