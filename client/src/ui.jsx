import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Flower2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useStudio, message } from './session';
export function Brand() {
  return (
    <Link to="/" className="brand">
      <Flower2 aria-hidden="true" />
      Salon<span>Sync</span>
    </Link>
  );
}
export function State({ record, children, empty = 'No records yet.' }) {
  const { reload } = useStudio();
  if (record.error)
    return (
      <div className="state error" role="alert">
        {record.error}{' '}
        <button className="text-btn" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (!record.data)
    return (
      <div className="skeleton" aria-label="Loading" role="status">
        <i />
        <i />
        <i />
      </div>
    );
  if (record.data.items?.length === 0) return <p className="state">{empty}</p>;
  return children(record.data);
}
export function Pages({ data, page, setPage }) {
  if (!data || data.total <= data.limit) return null;
  return (
    <div className="pages">
      <button aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}>
        <ChevronLeft />
      </button>
      <span>
        Page {page} of {Math.ceil(data.total / data.limit)}
      </span>
      <button
        aria-label="Next page"
        disabled={page * data.limit >= data.total}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
export function Action({ work, children, className = 'btn', after, disabled = false }) {
  const [busy, set] = useState(false),
    { toast, reload } = useStudio();
  return (
    <button
      type="button"
      className={className}
      disabled={busy || disabled}
      onClick={async () => {
        set(true);
        try {
          await work();
          reload();
          if (after) after();
        } catch (e) {
          toast(message(e));
        } finally {
          set(false);
        }
      }}
    >
      {busy ? 'Working…' : children}
    </button>
  );
}
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Head({ title, subtitle, children }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}
export function BookLink({ to = '/book', children = 'Book a visit', className = 'btn primary' }) {
  return (
    <Link className={className} to={to}>
      {children}
      <ArrowRight size={16} />
    </Link>
  );
}
export function Form({ onSave, submit = 'Save changes', children }) {
  const [busy, set] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setError('');
        set(true);
        try {
          await onSave(data);
        } catch (ex) {
          setError(message(ex));
        } finally {
          set(false);
        }
      }}
    >
      {children}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn primary">
        {busy ? 'Saving…' : submit}
        <Check size={16} />
      </button>
    </form>
  );
}
export function Back() {
  return (
    <Link className="text-btn" to="/workspace">
      <ArrowLeft size={16} /> Workspace
    </Link>
  );
}
