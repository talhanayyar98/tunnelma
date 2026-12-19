'use client';

import type { Researcher, ResearcherRole } from '@tunnelma/shared';
import { MeResponse } from '@tunnelma/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, use, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { api, ApiRequestError, errorMessage } from '../../lib/api';
import { initials } from '../../lib/initials';
import { Alert } from '../ui/alert';
import { ConfirmDialog } from '../ui/dialog';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { SiteHeader } from '../ui/site-header';
import { Loading } from '../ui/spinner';

const ResearcherContext = createContext<Researcher | null>(null);

/** The signed-in researcher. Only inside the researcher pages. */
export function useResearcher(): Researcher {
  const researcher = use(ResearcherContext);
  if (!researcher)
    throw new Error('useResearcher() is only available inside the researcher pages.');
  return researcher;
}

/** Viewers can look at everything but change nothing. */
export function useCanEdit(): boolean {
  return useResearcher().role !== 'viewer';
}

export const ROLE_LABEL: Record<ResearcherRole, string> = {
  admin: 'Admin',
  researcher: 'Researcher',
  viewer: 'Viewer',
};

export const ROLE_TEXT: Record<ResearcherRole, string> = {
  admin: 'You can change everything, including accounts.',
  researcher: 'You can manage studies and download exports.',
  viewer: 'You can look at everything but change nothing.',
};

/** The researcher pages, and which paths belong to each. */
const NAV: {
  href: string;
  label: string;
  icon: IconName;
  section: (path: string) => boolean;
  adminOnly?: boolean;
}[] = [
  {
    href: '/researcher',
    label: 'Studies',
    icon: 'list',
    section: (path) =>
      path === '/researcher' ||
      path.startsWith('/researcher/studies') ||
      path.startsWith('/researcher/sessions'),
  },
  {
    href: '/researcher/tasks',
    label: 'Tasks',
    icon: 'code',
    section: (path) => path.startsWith('/researcher/tasks'),
  },
  {
    href: '/researcher/task-sets',
    label: 'Task sets',
    icon: 'layers',
    section: (path) => path.startsWith('/researcher/task-sets'),
  },
  {
    href: '/researcher/activity',
    label: 'Activity',
    icon: 'activity',
    section: (path) => path === '/researcher/activity',
    adminOnly: true,
  },
  {
    href: '/researcher/accounts',
    label: 'Accounts',
    icon: 'users',
    section: (path) => path === '/researcher/accounts',
    adminOnly: true,
  },
];

/** Where someone with a one-time password must go first (ADR 0020). */
const ACCOUNT_PAGE = '/researcher/account';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; researcher: Researcher };

/** Checks the login, then shows the researcher pages with a header. */
export function ResearcherShell({ children }: { children: ReactNode }): ReactNode {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const abort = new AbortController();
    api('/auth/me', { schema: MeResponse, signal: abort.signal }).then(
      ({ researcher }) => {
        // A one-time password opens only the page that replaces it.
        if (researcher.mustChangePassword && pathname !== ACCOUNT_PAGE) {
          router.replace(ACCOUNT_PAGE);
          return;
        }
        setState({ kind: 'ready', researcher });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        if (error instanceof ApiRequestError && error.status === 401) {
          router.replace(`/researcher/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        setState({ kind: 'error', message: errorMessage(error) });
      },
    );
    return () => {
      abort.abort();
    };
  }, [router, pathname]);

  if (state.kind !== 'ready') {
    return (
      <>
        <SiteHeader brandHref="/researcher" tag="Research" />
        <main className="page" data-size="wide">
          {state.kind === 'loading' ? <Loading /> : <Alert tone="error">{state.message}</Alert>}
        </main>
      </>
    );
  }

  return (
    <ResearcherContext value={state.researcher}>
      <SiteHeader
        brandHref="/researcher"
        tag="Research"
        nav={
          <nav className="site-nav" aria-label="Research">
            {NAV.filter((item) => !item.adminOnly || state.researcher.role === 'admin').map(
              (item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  data-active={item.section(pathname)}
                  aria-current={pathname === item.href ? 'page' : undefined}
                >
                  <Icon name={item.icon} size={16} /> {item.label}
                </Link>
              ),
            )}
          </nav>
        }
        end={<UserMenu researcher={state.researcher} />}
      />
      <main className="page" data-size="wide">
        <div key={pathname} className="enter">
          {children}
        </div>
      </main>
    </ResearcherContext>
  );
}

/** Who is logged in, with what role, and logging out (after asking). */
function UserMenu({ researcher }: { researcher: Researcher }): ReactNode {
  const router = useRouter();
  const menu = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const logout = async (): Promise<void> => {
    setBusy(true);
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/researcher/login');
  };

  return (
    <>
      <button type="button" className="user-button" popoverTarget="user-menu">
        <span className="avatar" aria-hidden="true">
          {initials(researcher.name)}
        </span>
        <span className="who">
          <strong>{researcher.name}</strong>
          <span>{ROLE_LABEL[researcher.role]}</span>
        </span>
        <Icon name="chevron-down" size={16} />
      </button>
      <div id="user-menu" ref={menu} popover="auto" className="menu">
        <div className="menu-head">
          <span className="avatar" data-size="large" aria-hidden="true">
            {initials(researcher.name)}
          </span>
          <div>
            <strong>{researcher.name}</strong>
            <span>{researcher.email}</span>
          </div>
        </div>
        <p className="menu-note">
          <Icon name="shield" size={16} />
          <span>
            <strong>{ROLE_LABEL[researcher.role]}.</strong> {ROLE_TEXT[researcher.role]}
          </span>
        </p>
        <Link
          href={ACCOUNT_PAGE}
          className="button menu-item"
          onClick={() => {
            menu.current?.hidePopover();
          }}
        >
          <Icon name="key" /> Change password
        </Link>
        <button
          type="button"
          className="menu-item danger-text"
          onClick={() => {
            menu.current?.hidePopover();
            setConfirming(true);
          }}
        >
          <Icon name="log-out" /> Log out
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Log out of Tunnelma?"
        icon="log-out"
        confirmLabel="Log out"
        busyLabel="Logging out…"
        busy={busy}
        onConfirm={() => void logout()}
        onCancel={() => {
          setConfirming(false);
        }}
      >
        <p>
          You are logged in as {researcher.name} ({researcher.email}). Changes you have not saved on
          this page will be lost.
        </p>
      </ConfirmDialog>
    </>
  );
}
