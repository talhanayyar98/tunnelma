import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { Icon } from '../components/ui/icons';
import type { IconName } from '../components/ui/icons';
import { PublicPage } from '../components/ui/site-header';
import { ConnectionStatus } from './connection-status';

export default function HomePage(): ReactNode {
  return (
    <PublicPage size="wide" backdrop={<HomeBackdrop />}>
      <section className="hero">
        <div className="hero-copy">
          <p className="hero-badge">
            <span className="hero-badge-icon">
              <Icon name="sparkles" size={14} />
            </span>
            Open research platform
          </p>
          <h1 className="hero-title">Tunnelma</h1>
          <p className="hero-tagline">
            How does programming <em>feel</em>?
          </p>
          <p className="lead">
            An open research platform for studying emotions in collaborative programming.
            Participants solve coding tasks in the browser and say how they feel; researchers get
            clean, documented data.
          </p>
          <div className="hero-actions">
            <Link className="button primary large" href="/join">
              <Icon name="key" /> Join a study <Icon name="arrow-right" className="nudge" />
            </Link>
            <Link className="button large hero-secondary" href="/researcher/login">
              <Icon name="beaker" /> I run studies
            </Link>
          </div>
          <p className="hero-note">
            <Icon name="lock" size={14} /> Join with the code your researcher gives you. No name, no
            email.
          </p>
          <p className="definition">
            <dfn>tunnelma</dfn> <span>Finnish</span> mood, atmosphere
          </p>
        </div>
        <HeroArt />
      </section>

      <section className="how" aria-labelledby="how-title">
        <p className="eyebrow">How it works</p>
        <h2 id="how-title" className="section-title">
          Taking part takes three steps
        </h2>
        <ol className="steps">
          <Step icon="key" title="Join with a code">
            Type the study code you were given. You never give a name or an email address.
          </Step>
          <Step icon="code" title="Code in your browser">
            Solve short Python tasks in an editor that runs your code right on the page.
          </Step>
          <Step icon="message" title="Say how it feels">
            Now and then a short check-in asks how you feel. Your answers help researchers
            understand emotions in programming.
          </Step>
        </ol>
      </section>

      <section className="principles" aria-labelledby="principles-title">
        <p className="eyebrow">Built for research</p>
        <h2 id="principles-title" className="section-title">
          Careful with people, rigorous with data
        </h2>
        <div className="features">
          <Feature icon="camera-off" title="Works without a camera">
            Coding events and short check-ins are the core. Webcam signals are optional, and only in
            lab studies where the participant agrees.
          </Feature>
          <Feature icon="lock" title="Pseudonymous by design">
            Participants join with a study code and never give a name or an email address.
          </Feature>
          <Feature icon="shield" title="Transparent">
            Participants can always see what is recorded, and every prompt says why it appeared.
          </Feature>
          <Feature icon="layers" title="Research-grade data">
            Every event is timestamped, versioned and documented, ready for statistics and machine
            learning.
          </Feature>
        </div>
      </section>

      <div className="home-status">
        <ConnectionStatus />
      </div>
    </PublicPage>
  );
}

function Step({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <li className="step">
      <span className="step-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </li>
  );
}

function Feature({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <article className="feature card">
      <span className="feature-icon">
        <Icon name={icon} size={20} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </article>
  );
}

/** One thing floating behind the hero: an icon on a glass tile, or a line of code. */
interface Floater {
  show: IconName | { code: string };
  /** Left and top, in % of the backdrop. */
  x: number;
  y: number;
  /** 1 is far away (small, faint, soft), 3 is near. */
  depth: 1 | 2 | 3;
  tilt: number;
}

const FLOATERS: readonly Floater[] = [
  { show: 'code', x: 3, y: 20, depth: 3, tilt: -10 },
  { show: { code: 'def feel():' }, x: 6, y: 56, depth: 2, tilt: -4 },
  { show: 'atom', x: 2.5, y: 82, depth: 2, tilt: 8 },
  { show: 'braces', x: 47, y: 13, depth: 1, tilt: 6 },
  { show: 'sparkles', x: 94, y: 17, depth: 3, tilt: 10 },
  { show: 'heart', x: 96, y: 40, depth: 2, tilt: -6 },
  { show: { code: 'mood = "curious"' }, x: 86, y: 74, depth: 2, tilt: 3 },
  { show: 'bug', x: 96, y: 90, depth: 1, tilt: -12 },
  { show: 'git-branch', x: 70, y: 15, depth: 1, tilt: 4 },
  { show: 'terminal', x: 40, y: 92, depth: 1, tilt: -6 },
  { show: { code: '✓ 3/3 tests passed' }, x: 58, y: 79, depth: 1, tilt: -2 },
  { show: 'smile', x: 33, y: 13, depth: 1, tilt: -8 },
  { show: 'activity', x: 64, y: 94, depth: 2, tilt: 6 },
  { show: 'beaker', x: 98, y: 66, depth: 1, tilt: 12 },
  { show: 'message', x: 49, y: 56, depth: 1, tilt: -4 },
];

/** Soft moving light, a dot grid and floating code: the homepage's moving background. */
function HomeBackdrop(): ReactNode {
  return (
    <>
      <svg className="backdrop-defs" width="0" height="0" focusable="false">
        <defs>
          <linearGradient id="home-ai" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
            <stop offset="0" stopColor="#4f7bff" />
            <stop offset="0.5" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#f0609e" />
          </linearGradient>
        </defs>
      </svg>
      <div className="aurora" data-tone="blue" />
      <div className="aurora" data-tone="violet" />
      <div className="aurora" data-tone="pink" />
      <div className="dot-grid" />
      {FLOATERS.map((f, i) => (
        <span
          key={i}
          className={typeof f.show === 'string' ? 'floater' : 'floater floater-code'}
          data-depth={f.depth}
          style={
            {
              '--x': `${String(f.x)}%`,
              '--y': `${String(f.y)}%`,
              '--tilt': `${String(f.tilt)}deg`,
              '--dx': `${String(i % 2 === 0 ? 12 : -10)}px`,
              '--dy': `${String(-14 - (i % 3) * 7)}px`,
              '--dur': `${String(7 + ((i * 1.7) % 6))}s`,
              '--delay': `${String(-i * 1.3)}s`,
              '--in': `${String(150 + i * 60)}ms`,
            } as CSSProperties
          }
        >
          {typeof f.show === 'string' ? <Icon name={f.show} size={24} /> : f.show.code}
        </span>
      ))}
    </>
  );
}

/** A small, decorative picture of the task view: code, passing tests, a check-in and a timeline. */
function HeroArt(): ReactNode {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="mock-window">
        <div className="mock-bar">
          <i />
          <i />
          <i />
          <span>main.py</span>
          <b className="mock-run">
            <Icon name="play" size={11} /> Run
          </b>
        </div>
        <pre className="mock-code">
          <span className="k">def</span> <span className="f">average</span>(scores):{'\n'}
          {'    '}
          <span className="k">return</span> <span className="f">sum</span>(scores) /{' '}
          <span className="f">len</span>(scores){'\n\n'}
          <span className="f">print</span>(average([<span className="n">7</span>,{' '}
          <span className="n">5</span>, <span className="n">8</span>]))
          <span className="caret" />
        </pre>
        <div className="mock-tests">
          <Icon name="check-circle" size={16} /> 3 of 3 tests passed
        </div>
      </div>
      <div className="mock-checkin">
        <p>
          <Icon name="message" size={14} /> How do you feel right now?
        </p>
        <div>
          <span>Curious</span>
          <span className="on">Focused</span>
          <span>Confused</span>
        </div>
      </div>
      <div className="mock-timeline">
        <p>
          <Icon name="activity" size={14} /> Session timeline
        </p>
        <svg className="sparkline" viewBox="0 0 200 52" preserveAspectRatio="none">
          <defs>
            <linearGradient id="hero-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#4f7bff" />
              <stop offset="0.5" stopColor="#8b5cf6" />
              <stop offset="1" stopColor="#f0609e" />
            </linearGradient>
          </defs>
          <path
            className="timeline-line"
            d="M2 38 C 22 36, 30 18, 48 22 S 74 42, 94 30 S 124 8, 146 16 S 178 34, 198 12"
            fill="none"
            stroke="url(#hero-line)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="48" cy="22" r="4" />
          <circle cx="146" cy="16" r="4" />
        </svg>
        <div className="mock-legend">
          <span data-kind="edit">edits</span>
          <span data-kind="run">runs</span>
          <span data-kind="checkin">check-ins</span>
        </div>
      </div>
    </div>
  );
}
