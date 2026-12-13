import type { Metadata } from 'next';
import { DriverScreen } from '@/components/phone/DriverScreen';
import { config } from '@/lib/config';

export const metadata: Metadata = { title: 'Ambulance' };

export default async function DriverPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <DriverScreen initialId={id ?? config.demoAmbulanceId} />;
}
