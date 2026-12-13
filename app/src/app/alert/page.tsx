import type { Metadata } from 'next';
import { AlertScreen } from '@/components/phone/AlertScreen';

export const metadata: Metadata = { title: 'Nearby alert' };

export default async function AlertPage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  const { case: caseId } = await searchParams;
  return <AlertScreen caseParam={caseId} />;
}
