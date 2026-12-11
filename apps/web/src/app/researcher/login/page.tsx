import type { Metadata } from 'next';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

import { LoginForm } from '../../../components/researcher/login-form';
import { LogoMark } from '../../../components/ui/logo';
import { PublicPage } from '../../../components/ui/site-header';

export const metadata: Metadata = { title: 'Log in · Tunnelma' };

export default function LoginPage(): ReactNode {
  return (
    <PublicPage size="narrow">
      <div className="card login-card">
        <LogoMark size={52} />
        <h1>Researcher login</h1>
        <p className="lead">
          Accounts are made by an administrator. Participants don’t log in: they join with a study
          code.
        </p>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </PublicPage>
  );
}
