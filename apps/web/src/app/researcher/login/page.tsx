import type { Metadata } from 'next';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

import { LoginForm } from '../../../components/researcher/login-form';

export const metadata: Metadata = { title: 'Log in · Tunnelma' };

export default function LoginPage(): ReactNode {
  return (
    <main>
      <h1>Researcher login</h1>
      <p className="lead">
        Accounts are made by an administrator. Participants don’t log in: they join with a study
        code.
      </p>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
