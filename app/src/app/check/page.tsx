import type { Metadata } from 'next';
import { CheckScreen } from '@/components/phone/CheckScreen';

export const metadata: Metadata = { title: 'Ride mode' };

export default function CheckPage() {
  return <CheckScreen />;
}
