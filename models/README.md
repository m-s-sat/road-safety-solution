# Models

Every model Crash2Care uses lives here, one folder per model, with a `NOTICE.md` saying where
it came from and under what licence.

| Folder | What it does | Runs in | Trained by |
|---|---|---|---|
| `ssdlite_mobilenet_v2/` | COCO-SSD: finds vehicles and people in camera frames (Cameras screen) | the browser (TensorFlow.js) | Google, on the COCO dataset (Apache-2.0) |

**How the app gets them.** The browser can only download files the Next.js app serves, so
`app/scripts/sync-models.mjs` copies this folder to `app/public/models/` every time you run
`npm run dev` or `npm run build` (npm's `predev` and `prebuild` hooks). Edit or add models
**here**, never in `app/public/models/`: that copy is overwritten and is not kept in git.
Docker copies this folder into the app image as well (see `docker-compose.yml`).

The app loads `/models/ssdlite_mobilenet_v2/model.json`. Change `NEXT_PUBLIC_MODEL_URL` in
`app/.env.local` to load it from somewhere else.
