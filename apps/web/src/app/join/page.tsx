import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { JoinForm } from '../../components/consent/join-form';
import { Icon } from '../../components/ui/icons';
import { PublicPage } from '../../components/ui/site-header';
import { JOIN_STEPS, Stepper } from '../../components/ui/stepper';

export const metadata: Metadata = { title: 'Join a study · Tunnelma' };

export default function JoinPage(): ReactNode {
  return (
    <PublicPage size="narrow">
      <Stepper steps={JOIN_STEPS} current={0} />
      <div className="card join-card">
        <span className="icon-badge" data-size="large">
          <Icon name="key" size={26} />
        </span>
        <h1>Join a study</h1>
        <p className="lead">
          Enter the code your teacher or the research team gave you. You will not be asked for your
          name or email.
        </p>
        <JoinForm />
      </div>
    </PublicPage>
  );
}
