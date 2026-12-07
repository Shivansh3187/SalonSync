import React, { useState } from 'react';
import { api, dayKey, rupees, time, when, useData, useStudio } from './session';
import { Action, BookLink, Field, Form, Head, Pages, State } from './ui';
import { Times } from './booking';
let checkoutScript;
function loadCheckout() {
  if (!checkoutScript)
    checkoutScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve;
      script.onerror = () => {
        checkoutScript = null;
        reject(new Error('Checkout could not load'));
      };
      document.head.appendChild(script);
    });
  return checkoutScript;
}
function Checkout({ visit, done }) {
  const [order, setOrder] = useState(null),
    { user, toast, reload } = useStudio();
  return (
    <div className="inset">
      <h3>Payment · {rupees(visit.price)}</h3>
      {!order ? (
        <Action
          work={async () =>
            setOrder((await api.post('/payments/order', { appointment: visit._id })).data)
          }
        >
          Open payment
        </Action>
      ) : order.provider === 'demo' ? (
        <>
          <p>Local demo payment. No money is collected.</p>
          <div className="row">
            {[true, false].map((ok) => (
              <Action
                key={String(ok)}
                className={ok ? 'btn primary' : 'btn'}
                work={async () => {
                  await api.post('/payments/demo', { order: order.order, success: ok });
                  toast(ok ? 'Demo payment recorded' : 'Demo failure recorded');
                  done();
                }}
              >
                {ok ? 'Simulate success' : 'Simulate failure'}
              </Action>
            ))}
          </div>
        </>
      ) : (
        <Action
          work={async () => {
            await loadCheckout();
            const checkout = new window.Razorpay({
              key: order.key,
              order_id: order.order,
              amount: order.amount,
              currency: 'INR',
              name: 'SalonSync',
              description: visit.name,
              prefill: { name: user.name, email: user.email },
              handler: async (r) => {
                try {
                  await api.post('/payments/verify', {
                    order: order.order,
                    payment: r.razorpay_payment_id,
                    signature: r.razorpay_signature,
                  });
                  toast('Payment verified');
                  reload();
                  done();
                } catch (e) {
                  toast(e.response?.data?.error || 'Payment verification pending');
                }
              },
            });
            checkout.on('payment.failed', () => toast('Payment was unsuccessful'));
            checkout.open();
          }}
        >
          Open Razorpay test checkout
        </Action>
      )}
    </div>
  );
}
function Visit({ a }) {
  const { user, toast, reload } = useStudio(),
    [mode, setMode] = useState(''),
    [date, setDate] = useState(dayKey(a.start)),
    [slot, setSlot] = useState('');
  const change = (action, extra = {}) => api.patch('/appointments/' + a._id, { action, ...extra });
  const act = (label, work) => (
    <Action className="btn small" work={work}>
      {label}
    </Action>
  );
  return (
    <article className="visit">
      <div className="visit-top">
        <div className="date-tile">
          <small>
            {new Date(a.start).toLocaleDateString('en-IN', {
              timeZone: 'Asia/Kolkata',
              month: 'short',
            })}
          </small>
          <strong>{dayKey(a.start).slice(-2)}</strong>
        </div>
        <div className="grow">
          <h3>{a.name}</h3>
          <p>
            {time(a.start)} IST · {a.duration} min ·{' '}
            {user.role === 'customer' ? a.employee?.name : a.customer?.name}
          </p>
        </div>
        <div className="align-end">
          <span className={'badge ' + a.status}>{a.status.replace('_', ' ')}</span>
          <p>
            {rupees(a.price)} · {a.paymentStatus}
          </p>
        </div>
      </div>
      <div className="row actions">
        {a.status === 'booked' && (
          <>
            <button onClick={() => setMode(mode === 'reschedule' ? '' : 'reschedule')}>
              Reschedule
            </button>
            <button onClick={() => setMode(mode === 'cancel' ? '' : 'cancel')}>Cancel visit</button>
          </>
        )}
        {a.status === 'booked' &&
          user.role !== 'customer' &&
          +new Date(a.start) <= Date.now() &&
          act('Start visit', () => change('start'))}
        {['in_progress', 'booked'].includes(a.status) &&
          user.role !== 'customer' &&
          +new Date(a.start) <= Date.now() &&
          act('Complete visit', () => change('complete'))}
        {user.role === 'customer' && a.paymentStatus !== 'paid' && a.status !== 'cancelled' && (
          <button onClick={() => setMode(mode === 'pay' ? '' : 'pay')}>Pay now</button>
        )}
        {user.role === 'customer' && a.status === 'completed' && (
          <button onClick={() => setMode(mode === 'review' ? '' : 'review')}>Rate visit</button>
        )}
      </div>
      {mode === 'cancel' && a.status === 'booked' && (
        <div className="inset">
          <p>
            Cancel your {a.name.toLowerCase()} visit on {when(a.start)}?
            {a.paymentStatus === 'paid' ? ' Contact the studio about your paid booking.' : ''}
          </p>
          {act('Confirm cancellation', async () => {
            await change('cancel');
            setMode('');
            toast('Appointment cancelled');
          })}
        </div>
      )}
      {mode === 'reschedule' && a.status === 'booked' && (
        <div className="inset">
          <Field label="New appointment date">
            <input
              type="date"
              min={dayKey()}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setSlot('');
              }}
            />
          </Field>
          <Times
            employee={a.employee._id}
            service={a.service}
            date={date}
            selected={slot}
            onSelect={setSlot}
          />
          <Action
            disabled={!slot}
            work={async () => {
              await change('reschedule', { start: slot });
              setMode((current) => (current === 'reschedule' ? '' : current));
              toast('Visit rescheduled');
            }}
          >
            Save new time
          </Action>
        </div>
      )}
      {mode === 'pay' && <Checkout visit={a} done={() => setMode('')} />}
      {mode === 'review' && (
        <div className="inset">
          <Form
            submit="Post review"
            onSave={async (f) => {
              await api.post('/reviews', {
                appointment: a._id,
                rating: Number(f.get('rating')),
                comment: f.get('comment'),
              });
              setMode('');
              reload();
              toast('Review posted');
            }}
          >
            <Field label="Rating">
              <select name="rating" defaultValue="5">
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Your review">
              <textarea name="comment" required minLength="2" maxLength="1000" />
            </Field>
          </Form>
        </div>
      )}
    </article>
  );
}
export function Visits() {
  const { user } = useStudio(),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(''),
    [date, setDate] = useState(''),
    [upcoming, setUpcoming] = useState(false);
  const record = useData(
    '/appointments?' + new URLSearchParams({ page, status, date, upcoming, limit: 8 }),
  );
  return (
    <>
      <Head title={user.role === 'employee' ? 'Your schedule' : 'Appointments'}>
        {user.role !== 'employee' && <BookLink />}
      </Head>
      <div className="filters">
        <Field label="Status">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {['booked', 'in_progress', 'completed', 'cancelled'].map((s) => (
              <option key={s} value={s}>
                {s.replace('_', ' ')}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Visit date">
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPage(1);
            }}
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={upcoming}
            onChange={(e) => {
              setUpcoming(e.target.checked);
              setPage(1);
            }}
          />
          Upcoming only
        </label>
      </div>
      <State record={record} empty="No appointments match this view.">
        {(d) => (
          <div className="stack">
            {d.items.map((a) => (
              <Visit a={a} key={a._id} />
            ))}
          </div>
        )}
      </State>
      <Pages data={record.data} page={page} setPage={setPage} />
    </>
  );
}
