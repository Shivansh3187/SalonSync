import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { api, useData, useStudio, dayKey, time, rupees } from './session';
import { Action, Field, Head, State } from './ui';
export function Calendar({ value, change }) {
  const today = dayKey(),
    [month, setMonth] = useState((value || today).slice(0, 7) + '-01');
  const date = new Date(month + 'T12:00:00Z');
  const shift = (n) => {
    const d = new Date(date);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 10));
  };
  const limit = dayKey(new Date(Date.now() + 180 * 86400000));
  const count = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <div className="calendar">
      <div className="month">
        <button
          aria-label="Previous month"
          disabled={month.slice(0, 7) <= today.slice(0, 7)}
          onClick={() => shift(-1)}
        >
          <ChevronLeft />
        </button>
        <strong>
          {date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
        </strong>
        <button
          aria-label="Next month"
          disabled={month.slice(0, 7) >= limit.slice(0, 7)}
          onClick={() => shift(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="cal-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((s, i) => (
          <small key={i}>{s}</small>
        ))}
        {Array.from({ length: (date.getUTCDay() + 6) % 7 }, (_, i) => (
          <span key={'blank' + i} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const d = month.slice(0, 8) + String(i + 1).padStart(2, '0');
          return (
            <button
              type="button"
              aria-label={d}
              aria-pressed={d === value}
              disabled={d < today || d > limit}
              key={d}
              className={d === value ? 'selected' : ''}
              onClick={() => change(d)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function Times({ employee, service, date, selected, onSelect }) {
  const record = useData(
    employee && service && date
      ? '/availability?' + new URLSearchParams({ employee, service, date })
      : null,
  );
  if (!employee || !service)
    return <p className="state">Select a service and specialist to see times.</p>;
  return (
    <State record={record}>
      {(d) => (
        <div className="times">
          {d.slots.length ? (
            d.slots.map((s) => (
              <button
                type="button"
                aria-pressed={s === selected}
                className={s === selected ? 'selected' : ''}
                key={s}
                onClick={() => onSelect(s)}
              >
                {time(s)}
              </button>
            ))
          ) : (
            <p>No openings on this date.</p>
          )}
        </div>
      )}
    </State>
  );
}
export function Booking() {
  const [query] = useSearchParams(),
    [service, setService] = useState(query.get('service') || ''),
    [employee, setEmployee] = useState(query.get('employee') || ''),
    [date, setDate] = useState(query.get('date') || dayKey()),
    [slot, setSlot] = useState('');
  const { user, toast } = useStudio(),
    nav = useNavigate(),
    loc = useLocation();
  const [customer, setCustomer] = useState('');
  const customers = useData(user?.role === 'admin' ? '/admin/users?role=customer&limit=100' : null);
  const services = useData('/services?limit=100'),
    employees = useData('/employees?limit=100' + (service ? '&service=' + service : ''));
  const svc = services.data?.items.find((s) => s._id === service),
    staff = employees.data?.items.find((e) => e.user._id === employee);
  const next = '/book?' + new URLSearchParams({ service, employee, date });
  return (
    <section className="section first">
      <Head
        title="Reserve a visit"
        subtitle="Choose your service, specialist and a time at the studio."
      />
      <div className="booking-grid">
        <div className="panel">
          {user?.role === 'admin' && (
            <Field label="Customer">
              <select value={customer} onChange={(e) => setCustomer(e.target.value)}>
                <option value="">Select customer</option>
                {customers.data?.items
                  .filter((u) => u.active)
                  .map((u) => (
                    <option value={u._id} key={u._id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <div className="two">
            <Field label="Service">
              <select
                value={service}
                onChange={(e) => {
                  setService(e.target.value);
                  setSlot('');
                }}
              >
                <option value="">Select service</option>
                {services.data?.items.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Specialist">
              <select
                value={staff ? employee : ''}
                onChange={(e) => {
                  setEmployee(e.target.value);
                  setSlot('');
                }}
              >
                <option value="">Select specialist</option>
                {employees.data?.items.map((e) => (
                  <option key={e._id} value={e.user._id}>
                    {e.user.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {(services.error || employees.error) && (
            <p className="error">{services.error || employees.error}</p>
          )}
          <h3>Appointment date</h3>
          <Calendar
            value={date}
            change={(d) => {
              setDate(d);
              setSlot('');
            }}
          />
          <h3>
            Available times <small>IST</small>
          </h3>
          <Times
            employee={staff ? employee : ''}
            service={service}
            date={date}
            selected={slot}
            onSelect={setSlot}
          />
        </div>
        <aside className="summary panel">
          <CalendarDays />
          <h2>Your visit</h2>
          <dl>
            {[
              ['Service', svc?.name],
              ['Specialist', staff?.user.name],
              ['Duration', svc && svc.duration + ' minutes'],
              ['Date', date],
              ['Time', slot && time(slot)],
              ['Price', svc && rupees(svc.price)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v || '—'}</dd>
              </div>
            ))}
          </dl>
          {!user ? (
            <Link
              className="btn primary"
              to={'/login?next=' + encodeURIComponent(loc.pathname === '/book' ? next : '/book')}
            >
              Sign in to book
            </Link>
          ) : user.role === 'employee' ? (
            <Link className="btn" to="/workspace">
              View your schedule
            </Link>
          ) : (
            <Action
              className="btn primary"
              disabled={!svc || !staff || !slot || (user.role === 'admin' && !customer)}
              work={async () => {
                await api.post('/appointments', {
                  service,
                  employee,
                  start: slot,
                  ...(customer ? { customer } : {}),
                });
                toast('Your appointment is confirmed');
                nav('/workspace/visits');
              }}
            >
              Confirm booking
            </Action>
          )}
        </aside>
      </div>
    </section>
  );
}
