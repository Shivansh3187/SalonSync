import React, { lazy, Suspense, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  Clock,
  CreditCard,
  LayoutGrid,
  List,
  LogOut,
  Scissors,
  Settings,
  Star,
  Users,
} from 'lucide-react';
import { api, useStudio, useData, when, rupees } from './session';
import { Head, BookLink, State, Pages, Action } from './ui';
import { Visits } from './visits';
import { Management, Hours, Profile } from './manage';
const Analytics = lazy(() => import('./charts'));
const entries = [
  ['', 'Overview', LayoutGrid],
  ['visits', 'Appointments', CalendarDays],
  ['hours', 'Working hours', Clock, ['employee']],
  ['analytics', 'Analytics', ChartNoAxesColumn, ['admin', 'employee']],
  ['services', 'Services', Scissors, ['admin']],
  ['employees', 'Employees', Users, ['admin']],
  ['customers', 'Customers', Users, ['admin']],
  ['payments', 'Payments', CreditCard, ['admin', 'customer']],
  ['reviews', 'Reviews', Star],
  ['notifications', 'Notifications', Bell],
  ['audit', 'Activity log', List, ['admin']],
  ['profile', 'Profile', Settings],
];
export function Records({ kind }) {
  const [page, setPage] = useState(1),
    [q, setQ] = useState('');
  const record = useData('/' + kind + '?' + new URLSearchParams({ page, q, limit: 12 }));
  const titles = {
    notifications: 'Notifications',
    reviews: 'Reviews',
    audit: 'Activity log',
    payments: 'Payments',
  };
  return (
    <>
      <Head title={titles[kind]} />
      {kind === 'audit' && (
        <input
          aria-label="Filter events"
          placeholder="Filter by event"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      )}
      <State record={record}>
        {(d) => (
          <div className="stack">
            {d.items.map((r) => (
              <article className="record" key={r._id}>
                <div>
                  <small>{when(r.at || r.createdAt)} IST</small>
                  <h3>
                    {kind === 'notifications'
                      ? r.title
                      : kind === 'reviews'
                        ? r.rating + ' / 5 · ' + r.name
                        : kind === 'payments'
                          ? rupees(r.amount) + ' · ' + r.status
                          : r.type}
                  </h3>
                  <p>
                    {kind === 'notifications'
                      ? r.body
                      : kind === 'reviews'
                        ? r.comment
                        : kind === 'payments'
                          ? (r.appointment?.name || 'Visit') +
                            ' · ' +
                            (r.provider === 'demo' ? 'Local demo payment' : 'Razorpay test')
                          : 'Record ' + r.key}
                  </p>
                </div>
                {kind === 'notifications' && !r.read && (
                  <Action
                    className="text-btn"
                    work={() => api.patch('/notifications/' + r._id, {})}
                  >
                    Mark read
                  </Action>
                )}
              </article>
            ))}
          </div>
        )}
      </State>
      <Pages data={record.data} page={page} setPage={setPage} />
    </>
  );
}
function Overview() {
  const { user } = useStudio(),
    record = useData('/appointments?upcoming=true&status=booked&limit=5');
  return (
    <>
      <Head
        title={'Welcome, ' + user.name.split(' ')[0]}
        subtitle={
          user.role === 'customer'
            ? 'Your visits at the studio.'
            : user.role === 'employee'
              ? 'Your schedule and personal performance.'
              : 'Your studio at a glance.'
        }
      >
        {user.role !== 'employee' && <BookLink />}
      </Head>
      <section className="panel">
        <div className="section-head">
          <h3>Upcoming visits</h3>
          <Link to="visits" className="text-btn">
            View appointments
          </Link>
        </div>
        <State record={record} empty="Your upcoming visits will appear here.">
          {(d) =>
            d.items.map((a) => (
              <div key={a._id} className="record">
                <strong>{a.name}</strong>
                <span>{when(a.start)} IST</span>
              </div>
            ))
          }
        </State>
      </section>
      {user.role !== 'customer' && <Analytics compact />}
    </>
  );
}
export default function Workspace() {
  const { user, ready, logout } = useStudio(),
    loc = useLocation();
  if (!ready) return <div className="state">Opening workspace…</div>;
  if (!user) return <Navigate replace to={'/login?next=' + encodeURIComponent(loc.pathname)} />;
  const allowed = entries.filter(([, , , roles]) => !roles || roles.includes(user.role));
  return (
    <div className="workspace">
      <aside className="side">
        <span className="eyebrow">{user.role} workspace</span>
        <nav>
          {allowed.map(([path, label, Icon]) => (
            <NavLink end key={path} to={'/workspace' + (path ? '/' + path : '')}>
              <Icon size={17} />
              {label}
            </NavLink>
          ))}
        </nav>
        <Action className="text-btn" work={logout}>
          <LogOut size={16} />
          Sign out
        </Action>
      </aside>
      <section className="work-content">
        <Suspense fallback={<p className="state">Loading workspace…</p>}>
          <Routes>
            {allowed.map(([path]) => {
              const content =
                path === '' ? (
                  <Overview />
                ) : path === 'visits' ? (
                  <Visits />
                ) : path === 'profile' ? (
                  <Profile />
                ) : path === 'hours' ? (
                  <Hours />
                ) : path === 'analytics' ? (
                  <Analytics />
                ) : ['employees', 'services', 'customers'].includes(path) ? (
                  <Management key={path} kind={path} />
                ) : (
                  <Records key={path} kind={path} />
                );
              return <Route key={path} index={!path} path={path || undefined} element={content} />;
            })}
            <Route path="*" element={<Navigate to="/workspace" replace />} />
          </Routes>
        </Suspense>
      </section>
    </div>
  );
}
