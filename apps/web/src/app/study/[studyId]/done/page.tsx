import { ParticipantCode } from '@tunnelma/shared';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Thank you · Tunnelma' };

export default async function DonePage({
  searchParams,
}: PageProps<'/study/[studyId]/done'>): Promise<ReactNode> {
  const { code } = await searchParams;
  const parsed = ParticipantCode.safeParse(code);
  return (
    <main>
      <h1>Thank you!</h1>
      <p className="lead">Your session is finished and your work has been saved.</p>
      {parsed.success && (
        <p>
          You took part as <strong data-testid="participant-code">{parsed.data}</strong>. If you
          want to ask about your data later, give the research team this code.
        </p>
      )}
      <p>You can close this tab now.</p>
    </main>
  );
}
