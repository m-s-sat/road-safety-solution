import type { Metadata } from 'next';
import { DemoScreen } from '@/components/demo/DemoScreen';

export const metadata: Metadata = { title: 'Live demo' };

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  const { case: caseId } = await searchParams;
  return <DemoScreen initialCase={caseId} />;
}
