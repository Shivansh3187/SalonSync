import React, { useState } from 'react';
import { api, useData, useStudio, rupees } from './session';
import { Field, Form, Head, Pages, State } from './ui';
function ServiceEditor({ item, done }) {
  return (
    <Form
      submit={item ? 'Save service' : 'Create service'}
      onSave={async (f) => {
        const data = {
          ...Object.fromEntries(f),
          duration: Number(f.get('duration')),
          price: Math.round(Number(f.get('price')) * 100),
          active: f.has('active'),
        };
        if (item) await api.put('/admin/services/' + item._id, data);
        else await api.post('/admin/services', data);
        done();
      }}
    >
      <Field label="Service name">
        <input name="name" defaultValue={item?.name} minLength="2" required />
      </Field>
      <Field label="Category">
        <select name="category" defaultValue={item?.category}>
          {['Hair', 'Colour', 'Care'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Description">
        <textarea name="description" defaultValue={item?.description} maxLength="500" />
      </Field>
      <div className="two">
        <Field label="Duration (minutes)">
          <input
            type="number"
            name="duration"
            min="15"
            max="480"
            step="15"
            defaultValue={item?.duration || 45}
            required
          />
        </Field>
        <Field label="Price (INR)">
          <input
            type="number"
            name="price"
            min="0.01"
            max="100000"
            step=".01"
            defaultValue={item ? item.price / 100 : 1000}
            required
          />
        </Field>
      </div>
      <label className="check">
        <input name="active" type="checkbox" defaultChecked={item?.active ?? true} />
        Available for booking
      </label>
    </Form>
  );
}
function EmployeeEditor({ item, done }) {
  const services = useData('/admin/services?limit=100'),
    profile = useData(item ? '/admin/employees/' + item._id : null);
  if (item && !profile.data) return <State record={profile}>{() => null}</State>;
  const p = profile.data;
  return (
    <Form
      submit={item ? 'Save specialist' : 'Create specialist'}
      onSave={async (f) => {
        const data = { title: f.get('title'), bio: f.get('bio'), services: f.getAll('services') };
        if (item) await api.put('/admin/employees/' + item._id, data);
        else
          await api.post('/admin/employees', {
            ...data,
            name: f.get('name'),
            email: f.get('email'),
            password: f.get('password'),
          });
        done();
      }}
    >
      {!item && (
        <>
          <Field label="Name">
            <input name="name" minLength="2" required />
          </Field>
          <Field label="Email">
            <input type="email" name="email" required />
          </Field>
          <Field label="Initial password">
            <input
              name="password"
              type="password"
              minLength="10"
              maxLength="72"
              required
              autoComplete="new-password"
            />
          </Field>
        </>
      )}
      <Field label="Specialty">
        <input name="title" defaultValue={p?.title} minLength="2" required />
      </Field>
      <Field label="Biography">
        <textarea name="bio" defaultValue={p?.bio} maxLength="500" />
      </Field>
      <fieldset>
        <legend>Services offered</legend>
        <State record={services}>
          {(d) => (
            <div className="checks">
              {d.items.map((s) => (
                <label className="check" key={s._id}>
                  <input
                    type="checkbox"
                    name="services"
                    value={s._id}
                    defaultChecked={p ? p.services.includes(s._id) : s.active}
                  />
                  {s.name}
                </label>
              ))}
            </div>
          )}
        </State>
      </fieldset>
    </Form>
  );
}
export function Management({ kind }) {
  const people = kind !== 'services',
    staff = kind === 'employees';
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [edit, setEdit] = useState(null);
  const { reload, toast } = useStudio(),
    title = { employees: 'Employees', customers: 'Customers', services: 'Services' }[kind];
  const data = useData(
    (people ? '/admin/users' : '/admin/services') +
      '?' +
      new URLSearchParams({ role: staff ? 'employee' : 'customer', q, page, limit: 10 }),
  );
  const done = () => {
    setEdit(null);
    reload();
    toast('Changes saved');
  };
  return (
    <>
      <Head title={title}>
        {(!people || staff) && (
          <button className="btn primary" onClick={() => setEdit({})}>
            Add {staff ? 'employee' : 'service'}
          </button>
        )}
      </Head>
      <input
        type="search"
        placeholder={'Search ' + kind}
        aria-label={'Search ' + kind}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
      />
      {edit && (
        <section className="panel edit">
          <header className="section-head">
            <h3>
              {edit._id ? 'Edit' : 'New'} {people ? 'account' : 'service'}
            </h3>
            <button onClick={() => setEdit(null)}>Close</button>
          </header>
          {!people ? (
            <ServiceEditor item={edit._id ? edit : null} done={done} />
          ) : (
            <>
              {edit._id && (
                <Form
                  onSave={async (f) => {
                    await api.patch('/admin/users/' + edit._id, {
                      name: f.get('name'),
                      active: f.has('active'),
                    });
                    done();
                  }}
                >
                  <Field label="Account name">
                    <input name="name" defaultValue={edit.name} required minLength="2" />
                  </Field>
                  <label className="check">
                    <input type="checkbox" name="active" defaultChecked={edit.active} />
                    Account active
                  </label>
                </Form>
              )}
              {staff && <EmployeeEditor item={edit._id ? edit : null} done={done} />}
            </>
          )}
        </section>
      )}
      <State record={data}>
        {(d) => (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>{people ? 'Email' : 'Price'}</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((row) => (
                  <tr key={row._id}>
                    <td>{row.name}</td>
                    <td>{people ? row.email : rupees(row.price)}</td>
                    <td>{row.active ? 'Active' : 'Archived'}</td>
                    <td>
                      <button className="text-btn" onClick={() => setEdit(row)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </State>
      <Pages data={data.data} page={page} setPage={setPage} />
    </>
  );
}
const clock = (m) =>
  String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export function Hours() {
  const data = useData('/hours'),
    { reload, toast } = useStudio();
  return (
    <>
      <Head title="Working hours" subtitle="Availability is shown in India Standard Time." />
      <State record={data}>
        {(p) => (
          <section className="panel">
            <Form
              onSave={async (f) => {
                await api.put('/hours', {
                  days: f.getAll('days').map(Number),
                  open: mins(f.get('open')),
                  close: mins(f.get('close')),
                  daysOff: String(f.get('off'))
                    .split(/[\s,]+/)
                    .filter(Boolean),
                });
                reload();
                toast('Working hours saved');
              }}
            >
              <fieldset>
                <legend>Working days</legend>
                <div className="checks">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
                    <label className="check" key={d}>
                      <input
                        name="days"
                        type="checkbox"
                        value={i + 1}
                        defaultChecked={p.days.includes(i + 1)}
                      />
                      {d}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="two">
                <Field label="Opens">
                  <input name="open" type="time" step="900" defaultValue={clock(p.open)} required />
                </Field>
                <Field label="Closes">
                  <input
                    name="close"
                    type="time"
                    step="900"
                    defaultValue={clock(p.close)}
                    required
                  />
                </Field>
              </div>
              <Field label="Days off (YYYY-MM-DD, separated by commas)">
                <textarea name="off" defaultValue={p.daysOff.join(', ')} />
              </Field>
            </Form>
          </section>
        )}
      </State>
    </>
  );
}
export function Profile() {
  const { user, updateUser, toast } = useStudio();
  return (
    <>
      <Head title="Profile settings" />
      <div className="panel">
        <Form
          onSave={async (f) => {
            const r = await api.patch('/auth/me', Object.fromEntries(f));
            updateUser(r.data);
            toast('Profile updated');
          }}
        >
          <Field label="Full name">
            <input name="name" minLength="2" required defaultValue={user.name} />
          </Field>
          <Field label="Email">
            <input value={user.email} readOnly />
          </Field>
          <Field label="Phone">
            <input type="tel" name="phone" maxLength="24" defaultValue={user.phone} />
          </Field>
        </Form>
      </div>
    </>
  );
}
