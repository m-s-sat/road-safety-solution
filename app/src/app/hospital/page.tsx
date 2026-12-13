import type { Metadata } from 'next';
import { HospitalScreen } from '@/components/hospital/HospitalScreen';
import { config } from '@/lib/config';

export const metadata: Metadata = { title: 'Hospital desk' };

export default async function HospitalPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <HospitalScreen initialId={id ?? config.demoHospitalId} />;
}
