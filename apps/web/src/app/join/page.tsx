import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { JoinForm } from '../../components/consent/join-form';

export const metadata: Metadata = { title: 'Join a study · Tunnelma' };

export default function JoinPage(): ReactNode {
  return (
    <main>
      <h1>Join a study</h1>
      <p className="lead">
        Enter the code your teacher or the research team gave you. You will not be asked for your
        name or email.
      </p>
      <JoinForm />
    </main>
  );
}
