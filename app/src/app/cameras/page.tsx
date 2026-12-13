import type { Metadata } from 'next';
import { CamerasScreen } from '@/components/cameras/CamerasScreen';

export const metadata: Metadata = { title: 'Highway cameras' };

export default function CamerasPage() {
  return <CamerasScreen />;
}
