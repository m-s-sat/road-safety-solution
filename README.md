# Crash2Care · from crash to care

Road Safety Hackathon 2027 (IIT Madras) · Theme 3: Emergency care that saves crash victims.

A crash is reported (by a person, by SMS, or by the phone's crash detector). The engine books the
**ambulance and the hospital bed at the same time**:

- **Ambulance:** the fastest free one by road gets 60 seconds to accept, then the next.
- **Bed:** the 10 nearest hospitals are found, those that can't treat the injury are dropped, and
  the top 3 are asked at once with 2 minutes to reply, then the next 3. The nearest "yes" is held
  and the others are released. The crew drives straight to the held bed, skipping a nearer clinic
  that can't help.
- **People nearby:** phones within 2 km get a one-way alert with spoken first aid. No reply is
  needed. **Only people who tap "I'm going" get a route**, so the server computes nothing for
  anyone else.
- Declines and missed replies are reported to the operator / NHAI.

> **Everything here is simulated:** the NH16 stretch (km 314–366.6, Vijayawada–Eluru), the
> hospitals, ambulances, phones and past crashes. Every screen says so.

## Screens (one colour and icon per role)

| Screen | Path | Who uses it |
|---|---|---|
| **Live demo** (brand gold) | `/demo` | the panel: one page with the map, the 8-step story, the driver's phone and a nearby person's phone |
| Control room (blue) | `/control` | 108 / NHAI operator: both booking loops, response clocks, every case |
| **Ambulances** (cyan) | `/ambulances` | fleet: every ambulance, its job, route and ETA, its driver's phone, every offer |
| Hospitals (green) | `/hospital` | emergency desk: bed requests, incoming patient, beds, honesty record |
| **People** (amber) | `/people` | public nearby: phones alerted, who chose to help, helpers moving to the scene |
| Cameras (red) | `/cameras` | highway CCTV with the crash detector |
| Planning (violet) | `/planning` | district planners: hotspots and ambulance waiting points |

Phone screens: `/report`, `/check` (ride mode), `/alert`, `/driver`. The demo pages show them
inside phone frames; **Open ↗** opens the real screen in a tab or on a phone.

## Simulated, live test and real cases

Every case carries a tag: **◆ SIMULATED**, **● LIVE TEST** or **REAL**.

- **Autopilot** (top bar, or the bar on `/demo`): starts a simulated crash every 30, 45 or 90 s,
  from mixed sources (a person's report, a rider's phone that felt a crash, a highway camera),
  with at most 3 simulated cases open at once (real cases do not hold it up). Simulated drivers accept or decline, simulated hospital desks say
  yes or full, and a few simulated people nearby tap "I'm going" and are seen moving to the
  scene. Speed 1×–8× makes the ambulances drive faster on screen. **One simulated crash** starts
  just one.
- **Live test case** (button on `/demo`, `/control`, `/ambulances`, `/people`): a real case for the
  team to play. Nothing answers by itself for the team's roles:
  - **AMB-12's phone** (`/driver?id=AMB-12`): accept the job in 60 s, then **Patient on board**
    and **Arrived · hand over**.
  - **Medical College Hospital's desk** (`/hospital?id=H-MCH`): accept the bed request in 90 s.
  - **A person nearby** (`/alert?case=…`): tap **I'm going** (optional).

  The crash is placed where AMB-12 is the fastest free ambulance and Medical College Hospital is
  the nearest hospital that can treat it, so both team roles are asked first. Other ambulances
  and hospitals still answer by themselves if the team misses a window, as in real life. The
  **Live test · your steps** card on `/demo` shows what is waiting on whom.
- **Real case** (a phone report on `/report`, ride mode on `/check`, a camera alert an operator
  confirmed on `/cameras`, or an SMS): anyone can make one on the public demo, often with nobody
  at the team's phones. AMB-12's phone and the hospital desk get 20 s to answer first; after
  that the simulator answers for them, so the case never stalls.

**Private demos.** Every browser gets its own demo world on the server (its own ambulances,
hospitals, cases and autopilot), so one visitor's crashes never show on another visitor's
screens. The app keeps a random id in the browser and sends it with every call as `?s=…`. To
play a role on a phone in the same demo, use **Phones ▾ → Copy phone link** and open that link
on the phone. **Start over** gives the browser a new, empty demo. The server runs at most
`MAX_SESSIONS` worlds (default 25) and stops one nobody has looked at for `SESSION_IDLE_S`
(default 30 min). `ISOLATE_SESSIONS=false` goes back to one shared world.

API: `POST /api/live-test` starts a live test case; `GET` / `POST /api/sim/autopilot` reads or
changes the autopilot (`{"on": true, "every_s": 45, "speed": 4}`).

## Layout

```
.
├── .vscode/                  shared VS Code setup: run and debug, tasks, settings, extensions
├── docker-compose.yml        server + app
├── render.yaml               Render Blueprint for the server (see "Deploy")
├── models/                   model weights, one folder per model (copied into the app on dev/build)
│   └── ssdlite_mobilenet_v2/ COCO-SSD camera model, 18 MB, with NOTICE.md (source, licence)
├── server/                   Python 3.13 · FastAPI · the engine
│   ├── .env.example          settings for development, demo values (copy to .env)
│   ├── .env.prod             settings for production (Render), kept out of git
│   ├── goldenhour/
│   │   ├── engine/           no web code here: plain Python, tested on its own
│   │   │   ├── graph.py          road graph, Dijkstra, reverse Dijkstra, A*
│   │   │   ├── spatial.py        grid spatial index (radius, k-nearest)
│   │   │   ├── cache.py          LRU route cache
│   │   │   ├── timing_wheel.py   O(1) timers for every 60 s / 2 min window
│   │   │   ├── concurrency.py    sharded executor, ranked locks, RW lock
│   │   │   ├── models.py         Ambulance, Hospital, Case, Offer, Ask …
│   │   │   ├── dispatch.py       ambulance loop
│   │   │   ├── beds.py           hospital loop
│   │   │   ├── alerts.py         nearby alert, opt-in helper routes
│   │   │   ├── triage.py         fixed severity rules (no AI)
│   │   │   ├── first_aid.py      first-aid cards (drafts until a doctor checks them)
│   │   │   ├── planning.py       hotspots and ambulance waiting points
│   │   │   ├── sim.py            simulator: moves ambulances, autopilot, simulated
│   │   │   │                     drivers, desks and helpers (live test roles left to people)
│   │   │   ├── world.py          the demo NH16 world
│   │   │   └── engine.py         facade tying it together
│   │   └── api/              FastAPI routes, WebSocket hub, settings
│   └── tests/                pytest: structures, concurrency, full flows, API
└── app/                      Next.js 16 (App Router, TypeScript), Tailwind CSS v4
    ├── .env.example          settings for development, demo values (copy to .env.local)
    ├── .env.prod             settings for production (Vercel), kept out of git
    └── src/
        ├── app/              pages: / demo control ambulances hospital people cameras planning
        │                     report check alert driver
        │   ├── globals.css   design tokens (colours, fonts, radii, motion) and helpers
        │   ├── map.css       Leaflet marker styles
        │   └── template.tsx  page change animation
        ├── components/
        │   ├── layout/       Navbar, PhoneShell, Logo, role icons, connection pill
        │   ├── sim/          autopilot bar, SIMULATED / LIVE TEST tags, phone frame, story strip
        │   ├── demo/         the live demo page
        │   ├── dash/         shared dashboard parts (page head, KPIs)
        │   ├── ambulances/   fleet dashboard
        │   ├── people/       people nearby dashboard
        │   ├── ui/           Button, Card, Pill, Chip, Ring, Segmented, Toggle, Dialog
        │   ├── map/          Leaflet map + layers (road, ambulances, hospitals, helpers …)
        │   ├── control/      control room: target clocks, case panel, cases table
        │   ├── cameras/      camera feed, crash-rule stages, operator confirm
        │   ├── hospital/     bed requests, incoming patient, beds and record
        │   ├── planning/     coverage and rotation
        │   └── phone/        report, ride mode, nearby alert, ambulance driver
        └── lib/              live store (one WebSocket), API client, offline outbox,
                              crash detector, speech, formatting, types, cx (class names)
            └── vision/       COCO-SSD loader, IoU tracker, crash rule, simulated CCTV
```

### Styling and motion

Every screen is styled with [Tailwind CSS](https://tailwindcss.com) utility classes. The
colours, fonts, radii and motion live in one place, the `@theme` block of
`app/src/app/globals.css`, and become classes such as `bg-panel`, `text-muted`,
`rounded-card` and `animate-rise`. A few helpers sit next to them:

- `tone-blue`, `tone-green` … on a wrapper sets the role colour; `text-tone`, `bg-tone/15` and
  `border-tone` inside it use it.
- `stagger` makes a block's children arrive one after another; `lift` raises a clickable card
  with a glow in its role colour; `sheen` sweeps light across a solid button.
- `cx()` from `@/lib/cx` joins class names, and a class passed in from outside wins over the
  component's own (`<Card className="p-0">`).

Screens are built for phones first (from 320 px wide) and widen at Tailwind's breakpoints
(`sm` 640, `md` 768, `lg` 1024, `xl` 1280), plus `xs` 416 and `3xl` 1640. Below 1024 px the
navbar becomes a menu that scrolls on its own. Changing screens animates (the old page fades,
the new one rises, the navbar stays still) where the browser supports view transitions.
All motion is off when the device asks for reduced motion.

## Run it

You need Python 3.13 and Node 22.

**Server** (port 8000):

```powershell
cd server
python -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn goldenhour.api.app:app --reload
```

**App** (port 3000), in a second terminal:

```powershell
cd app
npm install
npm run dev
```

Open http://localhost:3000. Optional: copy `server/.env.example` to `server/.env` and
`app/.env.example` to `app/.env.local` to change settings. Both run with demo values out of the
box. Each part reads only its own folder's files, whichever folder you start it from.

Or with Docker: `docker compose up --build`.

**In VS Code:** Run and Debug → **Server + App** starts both with the debugger attached
(breakpoints work in Python and in Next.js). Terminal → Run Task has the rest: run for phones on
Wi-Fi, all tests, a production build, and redrawing the icons.

**Tests:** `cd server` then `.\.venv\Scripts\python -m pytest`. In `app`: `npm test` (vision
tracker and crash rule), `npm run typecheck` and `npm run build`.

## Deploy (server on Render, app on Vercel)

Each part has two settings files in its own folder, both kept out of git: `.env` for
development and `.env.prod` for production. Hosts can't read files that aren't in the
repository, so for a deploy you paste each `.env.prod` into the host's environment settings
(both hosts accept a whole `.env` at once). Values set on the host always win. Secrets (SMS
gateway password, webhook token) go only in the host's dashboard.

**1. Server on Render**

1. Push the repository to GitHub.
2. In `server/.env.prod`, set `CORS_ORIGINS` and `PUBLIC_APP_URL` to the app's address
   (Vercel gives `https://<project>.vercel.app`; `CORS_ORIGIN_REGEX` also lets that project's
   preview deploys in).
3. Render: **New → Blueprint**, pick the repository. `render.yaml` creates `crash2care-api`
   (Python 3.13, root folder `server`, health check `/health`, `APP_ENV=production`).
4. In the service: **Environment → Add from .env**, paste `server/.env.prod`, save (it redeploys).
5. Check `https://<service>.onrender.com/health` answers `"ok": true`.

The engine keeps every case in memory, so it runs as **one process on one instance**; never
scale it out. On the free plan it sleeps after 15 minutes with no visits and the first visit
takes about a minute to wake it, with a fresh simulated world: open it a few minutes before a
demo.

**2. App on Vercel**

1. In `app/.env.prod`, set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` to the Render address
   (`https://…` and `wss://…/ws`).
2. Vercel: **Add New → Project**, pick the repository, **Root Directory: `app`** (framework
   Next.js is detected).
3. **Environment Variables:** paste `app/.env.prod` into the first field (it splits the lines
   itself). The `NEXT_PUBLIC_*` values are built into the app, so redeploy after changing them.
4. Deploy, then open `/demo`. The badge in the top bar turns **Live** once the WebSocket to
   Render connects.

The camera model is copied from `models/` at build time. If the host's build cannot see that
folder, the build still succeeds and the camera screen loads the same model from Google.

On https, phones can share real GPS and the camera (they can't over plain http on the Wi-Fi).
Demo mode stays on in production: "Call 112" never dials.

Check a production build locally: `APP_ENV=production npm run build` in `app` reads
`app/.env.prod` and builds with the Render address; run `npm run build` again afterwards for
local use. `APP_ENV=production` on the server likewise reads `server/.env.prod`.

## Demo script (about 3 minutes)

1. Laptop: open **Control room**. Phone (or a second window): open **Report a crash**.
2. On the phone, answer the four questions and tap **Send for help**. The control room shows the
   crash, the 2 km alert ring, the ambulance offer ring and three hospitals asked at once.
3. Open **Ambulance driver** (it acts as AMB-12, which you answer by hand; the other ambulances
   answer by themselves). Accept within 60 s.
4. Open **Hospital desk** (acts as Medical College Hospital, answered by hand). Accept the bed
   request: the nearest yes is held and the others are released.
5. Open **Nearby alert**: first-aid steps, read aloud. Tap **I'm going · show my route**: only now
   is a route computed, and a helper dot appears in the control room.
6. Back on the driver screen: **Patient on board**, add crew notes, **Arrived**. The four clocks
   in the control room stop.

**Simulate a crash** in the control room starts a random crash that runs by itself. For the
panel, open **Live demo**, press **Start autopilot**, then **Start a live test case** to play it
by hand (see above).

### Testing on real phones (same Wi-Fi)

1. Start the server on all network addresses:
   `.\.venv\Scripts\python -m uvicorn goldenhour.api.app:app --reload --host 0.0.0.0 --timeout-graceful-shutdown 3`
2. Start the app as usual (`npm run dev`; it listens on the network too).
3. On each phone open `http://<laptop-ip>:3000/driver?id=AMB-12`, `/hospital?id=H-MCH` or
   `/alert?case=C-0001`. The app swaps `localhost` for the laptop's address by itself, and the
   server accepts calls from local network addresses.
4. Real GPS and the camera need HTTPS on a phone, so over plain http the phone uses the demo
   spot (the nearby alert stands on the road about 700 m before the crash).

Safety: nobody touches a phone while riding or driving; the attendant taps the driver screen.
No call is made to 112, 108 or 1033, and no real patient data is used.

`--timeout-graceful-shutdown 3` makes `--reload` restart quickly even if a browser keeps a live
connection open.

## Highway cameras (vision model)

The **Cameras** screen watches one of three simulated cameras on NH16 (CAM-1 km 320.5, CAM-2
km 341.8, CAM-3 km 352.4) and raises an alert when it sees a crash. An operator confirms every
alert before anything is dispatched.

**Model.** [COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd) (SSD Lite,
MobileNet v2), a ready-made object detector trained by Google on the COCO dataset, Apache-2.0.
We did not train it. It finds cars, trucks, buses, motorbikes, bicycles and people, and draws
boxes around them. It does not know what a crash is: our rule decides that.

- The code comes from npm (`@tensorflow-models/coco-ssd`, TensorFlow.js), in `app/node_modules`.
- The weights (6 files, about 18 MB) are **in this repo** at `models/ssdlite_mobilenet_v2/`,
  copied unchanged from Google's model storage (see the `NOTICE.md` there), so the camera works
  with no internet at the venue. The browser can only fetch files the app serves, so
  `npm run dev` and `npm run build` first copy `models/` into `app/public/models/` (a generated
  copy: edit `models/`, not that). The browser loads them the first time you pick Webcam or
  Video file. If they are missing, the app falls back to Google's copy. `NEXT_PUBLIC_MODEL_URL`
  changes where they come from.
- It runs **in the browser** (GPU through WebGL, else CPU). Video never goes to our server. The
  server gets only the camera id and the rule score after the operator confirms.

**How a crash is judged** (`app/src/lib/vision/`):

1. `detector.ts`: the model gives boxes for each frame. One frame is processed at a time; if
   the model is slower than the video, frames are skipped, never queued.
2. `tracker.ts`: boxes are matched frame to frame by overlap (IoU), so each vehicle keeps an id.
   Speed is measured in *box sizes per second*, so a far car and a near car are judged the same.
3. `crash-rule.ts`:
   - **Contact:** two vehicle boxes touch (found by sweep and prune, O(n log n)) while at least
     one moved faster than 0.8 sizes/s in the last 1.5 s.
   - **Stop:** within 1.5 s both are stopped (under 0.2 sizes/s) and still touching.
   - **Hold:** they stay that way for 3 s. Then an alert is raised with a rule score (for ranking
     alerts, not a probability).
   - Overtaking (they drive on) and slow queues (nobody was fast at contact) do not count. Every
     touching pair is followed on its own, so a car brushing past cannot hide a real crash.
4. The operator sees a snapshot (kept in the browser only) and presses **Confirm** or
   **False alarm**. A confirmed alert opens a case at the camera's km and direction. Severity
   then comes from the same fixed rules: with no answers yet, it is treated as critical.

**Sources:** *Simulated feed* draws traffic and uses the simulator's own positions as boxes,
without the model, so the rule can be shown anywhere. *Webcam* (try toy cars on a table: roll
one into the other, leave both still for 3 s) and *Video file* (a clip you have the rights to)
run the real model.

**Not covered yet:** single-vehicle crashes (into a divider, rollovers), a pedestrian being hit,
and night or rain footage. Boxes that overlap in a 2-D picture are not always touching in real
life. This is why a person confirms. Tests: `npm test` in `app` stages 10 crashes (all alerted
within 8 s) and plays 30 minutes of normal simulated traffic (no false alarm). The rule has not
yet been tested on real footage.

## How the engine is built

| Need | Structure / algorithm | Cost |
|---|---|---|
| Fastest ambulance to a crash | One **reverse Dijkstra** from the crash over a binary heap, then a min-heap of candidates | O((V+E) log V) once, not once per ambulance |
| Nearby ambulances, hospitals, phones | **Uniform grid spatial hash**, ring search with a bounded heap | O(1) update, about O(k) query |
| 10 nearest hospitals | Forward Dijkstra with early exit + `heapq.nsmallest` | stops when all targets are reached |
| "Can this hospital treat it?" | **Capability bitmask** (`IntFlag`) | O(1) |
| Helper route (opt-in only) | **A\*** with a haversine heuristic + **LRU cache** | computed only after "I'm going" |
| 60 s / 2 min reply windows | **Hashed timing wheel** | O(1) schedule and cancel |
| Ambulance position along a route | Polyline **prefix sums + binary search** | O(log n) |
| Waiting points by time of day | Kernel density on 500 m cells, **greedy max coverage** with int bitsets | |

**Concurrency (OS threads, no deadlocks):**

- Every case belongs to one **shard thread** (`crc32(case_id) % shards`), so a case has a single
  writer and needs no lock.
- Shared things (ambulances, hospitals) use **ranked locks**: always ambulance (20) before
  hospital (30). Taking them out of order raises an error at once, and every lock has a timeout
  as a backstop. This removes circular wait, one of the four conditions a deadlock needs.
- Moving a held bed between hospitals takes both locks together, in rank order (no hold-and-wait).
- A shard never blocks waiting on another shard. Timers only enqueue work. SMS and log writes run
  on a separate I/O pool.
- Live updates leave the engine threads through a copy-on-write event bus and enter asyncio with
  `call_soon_threadsafe`, through bounded per-client queues (a slow browser can't slow the engine).

## Low or no network

- The app queues a report on the phone and sends it when the signal returns.
- First-aid cards are cached on the phone after the first load.
- **SMS fallback:** text `CRASH 16.5948,80.8988 N` or `CRASH 342 N` to the gateway phone. The
  gateway (SMS Gateway for Android) posts it to `/api/sms/inbound`.
- Severity is worked out on the server from fixed rules, so it is the same however the report arrives.

## Safety rules for testing

- **Never call 112, 108 or 1033 while testing.** Demo mode (`NEXT_PUBLIC_DEMO_MODE=true`) shows a
  notice instead of dialling.
- **SMS goes only to the team's own phones.** The server refuses any number not in
  `SMS_ALLOWED_NUMBERS`. The demo numbers in `server/.env.example` are deliberately invalid.
- No real patient data. Blur faces and number plates in any photo or video.
- Nobody touches a phone while riding or driving: a passenger or attendant taps.
- Severity and first-aid text come from fixed rules and doctor-checked cards, never from AI.
  The cards in `server/goldenhour/engine/data/first_aid_cards.json` are **drafts** (`checked_by: null`)
  and the app shows a DRAFT badge until a doctor checks them.
- The Telugu screen labels in `app/src/lib/i18n.ts` need checking by a native speaker.

## Credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles from
  openstreetmap.org (light use only; use a keyed tile provider for anything bigger).
- Map library: [Leaflet](https://leafletjs.com).
- Vision model: [COCO-SSD for TensorFlow.js](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd)
  (Apache-2.0), trained by Google on the [COCO dataset](https://cocodataset.org).
- SMS gateway: [SMS Gateway for Android](https://sms-gate.app/) by capcom6
  ([local API docs](https://www.greptile.com/grepository/capcom6/android-sms-gateway/docs/local-http-api)).
- Fonts: Space Grotesk, Inter, JetBrains Mono (Google Fonts).
- Styling: [Tailwind CSS](https://tailwindcss.com) (MIT) and
  [tailwind-merge](https://github.com/dcastil/tailwind-merge) (MIT).
