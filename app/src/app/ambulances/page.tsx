import type { Metadata } from 'next';
import { AmbulancesScreen } from '@/components/ambulances/AmbulancesScreen';

export const metadata: Metadata = { title: 'Ambulances' };

export default async function AmbulancesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <AmbulancesScreen initialId={id} />;
}
