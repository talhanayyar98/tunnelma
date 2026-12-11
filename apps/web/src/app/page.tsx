import type { ReactNode } from 'react';

import { ConnectionStatus } from './connection-status';

export default function HomePage(): ReactNode {
  return (
    <main>
      <h1>Tunnelma</h1>
      <p className="lead">
        An open research platform for studying emotions in collaborative programming.
      </p>
      <ConnectionStatus />
    </main>
  );
}
