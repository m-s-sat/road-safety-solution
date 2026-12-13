import type { Metadata } from 'next';
import { ReportScreen } from '@/components/phone/ReportScreen';

export const metadata: Metadata = { title: 'Report a crash' };

export default function ReportPage() {
  return <ReportScreen />;
}
