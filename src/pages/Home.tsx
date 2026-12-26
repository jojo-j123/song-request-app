import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Headphones, KeyRound, LayoutDashboard, LockKeyhole, Monitor, Music2, Plus, Rocket, Trash2 } from 'lucide-react';
import { useBackend } from '@/hooks/useEvent';
import { Atmosphere } from '@/components/fx';
import { BrandMark, Segmented, Spinner, useUI } from '@/components/ui';
import { PinField } from '@/components/admin/common';
import { isValidPin, type EventInfo } from '@/lib/types';
import { applyTheme, DEFAULT_THEME } from '@/lib/utils';

export default function Home() {
  const backend = useBackend();
  const nav = useNavigate();
  const { toast, confirm } = useUI();
  const [events, setEvents] = useState<EventInfo[] | null>(null);
  const [tab, setTab] = useState<'new' | 'open'>('new');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [openPin, setOpenPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => applyTheme(DEFAULT_THEME), []);
  const refresh = async () => backend && setEvents(await backend.listEvents());
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend]);

  async function create(demo = false) {
    if (!backend) return;
    setError('');
    if (!demo && !name.trim()) return setError('Give your event a name.');
    if (!demo && !isValidPin(pin)) return setError('Choose a PIN of 4 to 8 digits.');
    setBusy(true);
    const r = await backend.createEvent(demo ? { name: 'Encore Showcase', id: 'showcase', pin: '0000' } : { name, pin });
    if (!r.ok || !r.data) {
      setBusy(false);
      return setError(r.message ?? 'Could not create the event.');
    }
    if (demo) {
      await backend.admin(r.data.id, { type: 'updateSettings', patch: { demo: { enabled: true, running: true, speed: 1, autoDj: true } } });
      window.open(`/display/${r.data.id}`, '_blank');
    }
    nav(`/admin/${r.data.id}`);
  }

  async function open() {
    if (!backend) return;
    setError('');
    if (!code.trim()) return setError('Enter the event code.');
    if (!isValidPin(openPin)) return setError('Enter the event PIN.');
    setBusy(true);
    const r = await backend.unlockEvent(code, openPin);
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.message ?? 'Could not open the event.');
    nav(`/admin/${r.data.eventId}`);
  }

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-ink">
      <div className="fixed inset-0">
        <Atmosphere density={0.8} calm />
      </div>
      <div className="relative z-10 mx-auto max-w-6xl px-5 py-8 lg:py-14">
        <header className="flex items-center gap-3">
          <BrandMark size={34} />
          <span className="font-display text-xl font-black tracking-tight">ENCORE</span>
        </header>

        <section className="mt-12 grid items-center gap-10 lg:mt-20 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="eyebrow">
              The interactive event music experience
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1, duration: 0.7 }}
              className="mt-5 font-display text-[44px] font-black leading-[0.95] tracking-tight sm:text-[72px]"
            >
              THE CROWD
              <br />
              <span className="text-gradient-anim glow-text">CREATES THE NIGHT.</span>
            </motion.h1>
            <p className="mt-6 max-w-xl text-lg text-white/60">
              Guests scan, request and vote from their phones. You run it from the booth. The big screen turns every request into a moment.
            </p>
            <ol className="mt-8 grid max-w-xl gap-3 sm:grid-cols-3">
              {['Name your event and pick a PIN', 'Open the big screen', 'Guests scan the QR code'].map((t, i) => (
                <li key={t} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white/75">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-magenta font-display text-sm font-black">{i + 1}</span>
                  {t}
                </li>
              ))}
            </ol>
          </div>

          <div className="glass rounded-3xl p-6">
            {!backend ? (
              <div className="grid h-60 place-items-center">
                <Spinner />
              </div>
            ) : (
              <>
                <Segmented
                  value={tab}
                  onChange={(v) => {
                    setTab(v);
                    setError('');
                  }}
                  options={[
                    { value: 'new', label: <><Plus className="h-4 w-4" /> New event</> },
                    { value: 'open', label: <><KeyRound className="h-4 w-4" /> Open event</> },
                  ]}
                />
                {tab === 'new' ? (
                  <form
                    className="mt-5 space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      create(false);
                    }}
                  >
                    <div>
                      <label className="label" htmlFor="ev-name">Event name</label>
                      <input id="ev-name" className="field" placeholder="Event name — e.g. Sara & Omar's Wedding" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
                    </div>
                    <div>
                      <label className="label" htmlFor="ev-pin">PIN for the DJ controls</label>
                      <PinField id="ev-pin" value={pin} onChange={setPin} placeholder="4–8 digits" />
                      <p className="mt-1.5 text-xs text-white/45">Anyone with this PIN can run the event. No account or email needed.</p>
                    </div>
                    {error && <p className="text-sm text-rose-300">{error}</p>}
                    <button disabled={busy} className="btn-primary w-full py-4 font-display tracking-wider">
                      {busy ? <Spinner /> : <>CREATE EVENT <ArrowRight className="h-4 w-4" /></>}
                    </button>
                    <button type="button" onClick={() => create(true)} disabled={busy} className="btn-ghost w-full py-3 text-sm">
                      <Rocket className="h-4 w-4" /> Or try the instant demo (PIN 0000)
                    </button>
                  </form>
                ) : (
                  <form
                    className="mt-5 space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      open();
                    }}
                  >
                    <div>
                      <label className="label" htmlFor="ev-code">Event code</label>
                      <input
                        id="ev-code"
                        className="field font-mono lowercase"
                        placeholder="e.g. sara-omar-wedding"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                      />
                      <p className="mt-1.5 text-xs text-white/45">It's the last part of the guest link: …/guest/<b>code</b></p>
                    </div>
                    <div>
                      <label className="label" htmlFor="open-pin">PIN</label>
                      <PinField id="open-pin" value={openPin} onChange={setOpenPin} />
                    </div>
                    {error && <p className="text-sm text-rose-300">{error}</p>}
                    <button disabled={busy} className="btn-primary w-full py-4 font-display tracking-wider">
                      {busy ? <Spinner /> : <>OPEN EVENT <LockKeyhole className="h-4 w-4" /></>}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </section>

        {events && events.length > 0 && (
          <section className="mt-16">
            <h2 className="eyebrow mb-4">Your events on this device</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {events.map((e) => (
                <div key={e.id} className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-display font-bold">{e.name}</div>
                    <div className="text-xs text-white/45">
                      code <span className="font-mono text-white/70">{e.id}</span> · {e.status === 'live' ? 'Live' : 'Ended'}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Link to={`/admin/${e.id}`} className="btn-primary px-3 py-2 text-sm" title="Dashboard">
                      <LayoutDashboard className="h-4 w-4" />
                    </Link>
                    <Link to={`/dj/${e.id}`} className="btn-ghost px-3 py-2 text-sm" title="DJ mode">
                      <Headphones className="h-4 w-4" />
                    </Link>
                    <Link to={`/player/${e.id}`} className="btn-ghost px-3 py-2 text-sm" title="Jukebox">
                      <Music2 className="h-4 w-4" />
                    </Link>
                    <a href={`/display/${e.id}`} target="_blank" rel="noreferrer" className="btn-ghost px-3 py-2 text-sm" title="Big screen">
                      <Monitor className="h-4 w-4" />
                    </a>
                    <button
                      className="btn-ghost px-3 py-2 text-sm text-white/40 hover:text-rose-300"
                      title="Delete event"
                      onClick={async () => {
                        if (await confirm({ title: `Delete “${e.name}”?`, body: 'All requests, votes and settings for this event are permanently deleted.', confirmText: 'Delete', danger: true })) {
                          const r = await backend!.deleteEvent(e.id);
                          if (!r.ok) toast(r.message ?? 'Could not delete', 'error');
                          refresh();
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
