import type { Lang } from './config';

// Screen labels only. First-aid steps come from the checked cards on the server, never from here.
// Telugu labels: have a native speaker check them before the demo.
const STRINGS = {
  report: { en: 'Report a crash', te: 'ప్రమాదాన్ని తెలియజేయండి' },
  where: { en: 'Where', te: 'ఎక్కడ' },
  whichWay: { en: 'Which way were you going?', te: 'మీరు ఏ వైపు వెళ్తున్నారు?' },
  north: { en: 'Towards Eluru (north)', te: 'ఏలూరు వైపు (ఉత్తరం)' },
  south: { en: 'Towards Vijayawada (south)', te: 'విజయవాడ వైపు (దక్షిణం)' },
  awake: { en: 'Is the person awake?', te: 'వ్యక్తి మెలకువగా ఉన్నారా?' },
  breathing: { en: 'Are they breathing?', te: 'శ్వాస తీసుకుంటున్నారా?' },
  bleeding: { en: 'Heavy bleeding?', te: 'ఎక్కువ రక్తస్రావం ఉందా?' },
  trapped: { en: 'Trapped in the vehicle?', te: 'వాహనంలో చిక్కుకున్నారా?' },
  yes: { en: 'Yes', te: 'అవును' },
  no: { en: 'No', te: 'కాదు' },
  dontKnow: { en: "Don't know", te: 'తెలియదు' },
  send: { en: 'Send for help', te: 'సహాయం కోసం పంపండి' },
  helpComing: { en: 'Help is on the way', te: 'సహాయం వస్తోంది' },
  noReply: { en: 'No need to reply. Stay safe first.', te: 'జవాబు అవసరం లేదు. ముందు మీరు సురక్షితంగా ఉండండి.' },
} as const;

export type Key = keyof typeof STRINGS;

export function t(key: Key, lang: Lang): string {
  return STRINGS[key][lang];
}
