import type { Metadata } from 'next';
import { PeopleScreen } from '@/components/people/PeopleScreen';

export const metadata: Metadata = { title: 'People nearby' };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  const { case: caseId } = await searchParams;
  return <PeopleScreen initialCase={caseId} />;
}
