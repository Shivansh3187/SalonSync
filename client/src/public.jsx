import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  MapPin,
  Search,
  Scissors,
  Sun,
  Sparkles,
} from 'lucide-react';
import { api, useData, useStudio, rupees } from './session';
import { BookLink, Field, Form, Head, Pages, State } from './ui';
const images = { Hair: 'cut', Colour: 'color', Care: 'care' };
const descriptions = {
  Hair: 'Precision cuts and effortless finishing.',
  Colour: 'Dimensional tones, gloss and shine.',
  Care: 'Restorative rituals for hair and scalp.',
};
export function Home() {
  const catalogue = useData('/services?limit=100');
  return (
    <>
      <section className="hero">
        <img src="/images/studio.jpg" alt="Sunlit salon with brass mirrors and styling chairs" />
        <div className="hero-shade" />
        <div className="hero-copy">
          <div className="hero-loc">
            <MapPin size={14} /> Bengaluru, India
          </div>
          <h1>
            Good hair.
            <br />
            <em>On your time.</em>
          </h1>
          <p>
            Find your treatment, choose your specialist, and reserve a little time for yourself.
          </p>
          <BookLink>Find an appointment</BookLink>
          {import.meta.env.VITE_PORTFOLIO === '1' && (
            <p>Portfolio demo · All appointments and payments are simulated.</p>
          )}
        </div>
        <div className="hero-note">
          <span /> By appointment
        </div>
      </section>
      <section className="section">
        <div className="section-head">
          <div>
            <span className="eyebrow">The treatment menu</span>
            <h2>Explore our services</h2>
          </div>
          <Link to="/services" className="text-btn">
            View all services <ArrowUpRight size={17} />
          </Link>
        </div>
        <State record={catalogue}>
          {(data) => (
            <div className="cards">
              {Object.entries(images)
                .filter(([k]) => data.items.some((s) => s.category === k))
                .map(([category, img]) => (
                  <Link
                    className="category-card"
                    key={category}
                    to={'/services?category=' + category}
                  >
                    <div className="card-photo">
                      <img src={'/images/' + img + '.jpg'} alt={category + ' treatments'} />
                    </div>
                    <div className="card-info">
                      <div>
                        <h3>{category}</h3>
                        <p>{descriptions[category]}</p>
                      </div>
                      <ArrowUpRight size={20} />
                    </div>
                  </Link>
                ))}
            </div>
          )}
        </State>
      </section>
    </>
  );
}
export function Services() {
  const [params, setParams] = useSearchParams(),
    category = params.get('category') || '';
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1);
  const data = useData('/services?' + new URLSearchParams({ q, category, page, limit: 9 }));
  return (
    <section className="section first">
      <Head title="The treatment menu" subtitle="Explore services, durations and studio pricing." />
      <div className="filters">
        <div className="pills">
          {['', 'Hair', 'Colour', 'Care'].map((c) => (
            <button
              key={c}
              className={category === c ? 'selected' : ''}
              onClick={() => {
                setParams(c ? { category: c } : {});
                setPage(1);
              }}
            >
              {c || 'All services'}
            </button>
          ))}
        </div>
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search services"
            placeholder="Search services"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      <State record={data} empty="No matching services.">
        {(d) => (
          <div className="cards">
            {d.items.map((s) => (
              <article className="menu-card" key={s._id}>
                <div className="service-icon">
                  {s.category === 'Hair' ? (
                    <Scissors />
                  ) : s.category === 'Care' ? (
                    <Sun />
                  ) : (
                    <Sparkles />
                  )}
                </div>
                <small>{s.category}</small>
                <h3>{s.name}</h3>
                <p>{s.description}</p>
                <div className="meta">
                  <span>
                    <Clock size={15} />
                    {s.duration} min
                  </span>
                  <strong>{rupees(s.price)}</strong>
                </div>
                <BookLink className="text-btn" to={'/book?service=' + s._id}>
                  Book service
                </BookLink>
              </article>
            ))}
          </div>
        )}
      </State>
      <Pages data={data.data} page={page} setPage={setPage} />
    </section>
  );
}
export function Team() {
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    record = useData('/employees?' + new URLSearchParams({ q, page }));
  return (
    <section className="section first">
      <Head title="Meet the studio" subtitle="Choose the specialist for your next visit." />
      <input
        aria-label="Search specialists"
        placeholder="Search specialists"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
      />
      <State record={record}>
        {(d) => (
          <div className="cards mt-6">
            {d.items.map((e) => (
              <article key={e._id} className="menu-card">
                <span className="avatar">
                  {e.user.name
                    .split(' ')
                    .map((s) => s[0])
                    .join('')}
                </span>
                <small>{e.title}</small>
                <h3>{e.user.name}</h3>
                <p>{e.bio}</p>
                <BookLink className="text-btn" to={'/book?employee=' + e.user._id}>
                  See availability
                </BookLink>
              </article>
            ))}
          </div>
        )}
      </State>
      <Pages data={record.data} page={page} setPage={setPage} />
    </section>
  );
}
export function Login({ register = false }) {
  const nav = useNavigate(),
    [query] = useSearchParams(),
    { accept } = useStudio(),
    next = query.get('next');
  const target = next?.startsWith('/') && !next.startsWith('//') ? next : '/workspace';
  return (
    <section className="auth-grid">
      <div className="auth-photo">
        <img src="/images/studio.jpg" alt="Salon interior" />
      </div>
      <div className="auth-copy">
        <span className="eyebrow">SalonSync</span>
        <h1>{register ? 'Join the studio' : 'Welcome back'}</h1>
        <p>
          {register
            ? 'Create an account to book your first visit.'
            : 'Sign in to manage your appointments.'}
        </p>
        <Form
          key={register}
          submit={register ? 'Create account' : 'Sign in'}
          onSave={async (f) => {
            const { data } = await api.post(
              '/auth/' + (register ? 'register' : 'login'),
              Object.fromEntries(f),
            );
            accept(data);
            nav(target, { replace: true });
          }}
        >
          {register && (
            <Field label="Full name">
              <input name="name" required minLength="2" maxLength="80" autoComplete="name" />
            </Field>
          )}
          <Field label="Email">
            <input type="email" name="email" required autoComplete="email" />
          </Field>
          <Field label="Password">
            <input
              type="password"
              name="password"
              minLength={register ? 10 : 1}
              maxLength="72"
              required
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </Field>
        </Form>
        <Link
          className="text-btn"
          to={(register ? '/login' : '/register') + '?next=' + encodeURIComponent(target)}
        >
          {register ? 'Already a member? Sign in' : 'Create an account'}
          <ArrowRight size={15} />
        </Link>
      </div>
    </section>
  );
}
