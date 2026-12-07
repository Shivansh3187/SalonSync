import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { Provider, useStudio } from './session';
import { Brand, BookLink } from './ui';
import { Home, Services, Team, Login } from './public';
import { Booking } from './booking';
import './styles.css';
const Workspace = lazy(() => import('./workspace'));
function App() {
  const { user, dark, toggle } = useStudio(),
    loc = useLocation();
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header className="top">
        <div className="nav-inner">
          <Brand />
          <nav aria-label="Studio">
            <NavLink end to="/">
              Studio
            </NavLink>
            <NavLink to="/services">Services</NavLink>
            <NavLink to="/team">Our team</NavLink>
          </nav>
          <div className="nav-actions">
            <button
              className="icon-btn"
              onClick={toggle}
              aria-label={dark ? 'Light mode' : 'Dark mode'}
            >
              {dark ? <Sun size={19} /> : <Moon size={18} />}
            </button>
            <Link className="login-link" to={user ? '/workspace' : '/login'}>
              {user ? 'Workspace' : 'Sign in'}
            </Link>
            <BookLink />
          </div>
        </div>
      </header>
      <main id="main">
        <Suspense fallback={<p className="state">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/services" element={<Services />} />
            <Route path="/team" element={<Team />} />
            <Route path="/book" element={<Booking />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Login register />} />
            <Route path="/workspace/*" element={<Workspace />} />
            <Route
              path="*"
              element={
                <section className="section first">
                  <h1>Page unavailable</h1>
                  <Link className="btn" to="/">
                    Return to studio
                  </Link>
                </section>
              }
            />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <Brand />
        <span>Salon studio · Bengaluru</span>
        <Link to="/services">Treatment menu</Link>
      </footer>
    </>
  );
}
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Provider>
      <App />
    </Provider>
  </BrowserRouter>,
);
