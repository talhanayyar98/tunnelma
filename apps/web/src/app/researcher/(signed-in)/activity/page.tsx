import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AllActivity } from '../../../../components/researcher/activity-log';

export const metadata: Metadata = { title: 'Activity · Tunnelma' };

export default function AllActivityPage(): ReactNode {
  return (
    <>
      <div className="title-row">
        <h1>Activity</h1>
        <p className="lead">
          Everything researchers and the system did, in every study. Only admins see this page.
        </p>
      </div>
      <AllActivity />
    </>
  );
}
