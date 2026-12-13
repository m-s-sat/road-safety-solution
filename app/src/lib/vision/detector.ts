import { config } from '@/lib/config';
import { VEHICLES, type Box, type Detector } from './types';

const KEEP = new Set([...VEHICLES, 'person']);

/** Google's copy, used only if the bundled one is missing. */
const GOOGLE_URL = 'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/model.json';

let loading: Promise<Detector> | null = null;

/**
 * COCO-SSD (SSD Lite, MobileNet v2) running in the browser with TensorFlow.js. It is a
 * ready-made detector trained on the COCO dataset (Apache-2.0), not trained by us: it finds
 * cars, trucks, buses, motorbikes and people, and our crash rule works on its boxes.
 *
 * The weights (6 files, about 18 MB) ship with the app in public/models, so the camera works
 * with no internet. They load on first use only and the browser caches them. If the bundled
 * copy is missing, they come from Google's model storage instead. Runs on the GPU through
 * WebGL when it can, else on the CPU. Frames never leave the device.
 */
export function loadCocoSsd(): Promise<Detector> {
  loading ??= (async () => {
    const tf = await import('@tensorflow/tfjs-core');
    await import('@tensorflow/tfjs-converter');
    await import('@tensorflow/tfjs-backend-cpu');
    await import('@tensorflow/tfjs-backend-webgl');
    const gpu = await tf.setBackend('webgl').catch(() => false);
    if (!gpu) await tf.setBackend('cpu');
    await tf.ready();
    const cocoSsd = await import('@tensorflow-models/coco-ssd');

    let from = 'bundled';
    let model: Awaited<ReturnType<typeof cocoSsd.load>>;
    try {
      model = await cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: config.modelUrl });
    } catch (err) {
      if (config.modelUrl === GOOGLE_URL) throw err;
      console.warn('Bundled model not found, loading it from Google instead', err);
      model = await cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: GOOGLE_URL });
      from = 'from Google';
    }

    return {
      name: `COCO-SSD lite · ${tf.getBackend() === 'webgl' ? 'GPU' : 'CPU'} · ${from}`,
      async detect(frame) {
        const preds = await model.detect(frame, 20, 0.4);
        return preds
          .filter((p) => KEEP.has(p.class))
          .map<Box>((p) => ({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3], label: p.class, score: p.score }));
      },
    };
  })();
  loading.catch(() => {
    loading = null; // let the person try again
  });
  return loading;
}
