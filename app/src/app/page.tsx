import Link from 'next/link';
import { Navbar } from '@/components/layout/Navbar';
import { DESK_LINKS, PHONE_LINKS } from '@/components/layout/links';
import { EngineStats } from '@/components/home/EngineStats';
import { RoleIcon } from '@/components/layout/RoleIcon';
import s from './home.module.css';


export default function Home() {
  return (
    <>
      <Navbar />
      <main className={s.page}>
        <section className={s.hero}>
          <p className={s.kicker}>Road Safety Hackathon 2027 · Theme 3 · prototype</p>
          <h1 className={s.title}>
            Book the ambulance <span>and</span> the hospital bed, at the same moment.
          </h1>
          <p className={s.lead}>
            A crash is reported or detected. The fastest ambulance gets 60 seconds to accept; three capable hospitals get two minutes to hold a bed. People
            nearby get spoken first aid, and only those who say they&apos;re going get a route.
          </p>
          <div className={s.ctas}>
            <Link href="/demo" className={s.ctaMain}>
              Open the live demo →
            </Link>
            <Link href="/control" className={s.ctaAlt}>
              Control room
            </Link>
            <Link href="/report" className={s.ctaAlt}>
              Report a crash (phone)
            </Link>
          </div>
        </section>

        <section className={s.groups}>
          <div>
            <h2 className={s.groupTitle}>Laptop screens</h2>
            <div className={s.cards}>
              {DESK_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={`${s.card} tone-${l.tone}`}>
                  <strong className={s.roleTitle}>
                    <RoleIcon kind={l.icon} size={18} /> {l.label}
                  </strong>
                  <small className={s.who}>{l.who}</small>
                  <span>{l.note}</span>
                </Link>
              ))}
            </div>
          </div>
          <div>
            <h2 className={s.groupTitle}>Phone screens</h2>
            <div className={s.cards}>
              {PHONE_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={s.card}>
                  <strong>
                    <span className={s.icon}>{l.icon}</span> {l.label}
                  </strong>
                  <span>{l.note}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <EngineStats />

        <p className={s.foot}>
          Cases marked SIMULATED are made up and played by the simulator; LIVE TEST cases are started and answered by the team. Every hospital,
          ambulance and phone is simulated. Map data © OpenStreetMap contributors. Severity uses fixed rules; first-aid cards are
          drafts until a doctor checks them.
        </p>
      </main>
    </>
  );
}
