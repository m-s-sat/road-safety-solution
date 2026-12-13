import type { Metadata } from 'next';
import { ControlRoom } from '@/components/control/ControlRoom';

export const metadata: Metadata = { title: 'Control room' };

export default async function ControlPage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  const { case: caseId } = await searchParams;
  return <ControlRoom initialCase={caseId} />;
}
