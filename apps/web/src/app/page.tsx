import Link from 'next/link';
import type { ReactNode } from 'react';

import { Icon } from '../components/ui/icons';
import type { IconName } from '../components/ui/icons';
import { PublicPage } from '../components/ui/site-header';
import { ConnectionStatus } from './connection-status';

export default function HomePage(): ReactNode {
  return (
    <PublicPage size="wide">
      <section className="hero">
        <div className="hero-copy">
          <p className="hero-badge">
            <Icon name="sparkles" size={14} /> Open research platform
          </p>
          <h1 className="hero-title">Tunnelma</h1>
          <p className="hero-tagline">
            How does programming <em>feel</em>?
          </p>
          <p className="lead">
            An open research platform for studying emotions in collaborative programming.
          </p>
          <div className="actions">
            <Link className="button primary large" href="/join">
              Join a study <Icon name="arrow-right" />
            </Link>
            <Link className="button large" href="/researcher/login">
              <Icon name="beaker" /> I run studies
            </Link>
          </div>
          <p className="definition">
            <dfn>tunnelma</dfn> <span>Finnish</span> mood, atmosphere
          </p>
        </div>
        <HeroArt />
      </section>

      <section className="features" aria-label="Principles">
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
      </section>

      <div className="home-status">
        <ConnectionStatus />
      </div>
    </PublicPage>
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
      <span className="icon-badge">
        <Icon name={icon} size={20} />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
    </article>
  );
}

/** A small, decorative picture of the task view: code, passing tests and a check-in. */
function HeroArt(): ReactNode {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="mock-window">
        <div className="mock-bar">
          <i />
          <i />
          <i />
          <span>main.py</span>
        </div>
        <pre className="mock-code">
          <span className="k">def</span> <span className="f">greet</span>(name):{'\n'}
          {'    '}
          <span className="k">return</span>{' '}
          <span className="s">f&quot;Hello, {'{name}'}!&quot;</span>
          {'\n\n'}
          <span className="f">print</span>(greet(<span className="s">&quot;world&quot;</span>))
        </pre>
        <div className="mock-tests">
          <Icon name="check-circle" size={16} /> All tests passed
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
    </div>
  );
}
