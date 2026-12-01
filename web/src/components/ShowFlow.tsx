'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  confirmed,
  ensureFan,
  getShow,
  myHold,
  myTickets,
  pay,
  releaseHold,
  stubAuthorize,
  takeHold,
  type Hold,
  type Payment,
  type Show,
} from '@/api';
import { Link } from '@/i18n';
import { useLiveSeats } from '@/live';
import { useSeatNames } from '@/seat-names';
import { PHONE, useMedia } from '@/media';
import { seatViews, totalCents, type SeatLook, type SeatView } from '@/seats';
import { PayStep } from './PayStep';
import { SeatCard } from './SeatCard';
import { Sheet } from './Sheet';
import { Steps } from './Steps';
import { QueueView } from './QueueView';
import { SeatList } from './SeatList';
import { SeatMap } from './SeatMap';
import { savedTickets, TicketView } from './TicketView';
import styles from './ShowFlow.module.css';

const MAX_SEATS = 6;
const LAPSE_POLL_MS = 3000;

type Phase = 'loading' | 'down' | 'missing' | 'race' | 'queue' | 'seats' | 'tickets';
type Note = { text: string; error?: boolean };

const passKey = (showId: string) => `pass:${showId}`;

// The card went through (or the bank is deciding): nothing is left for the fan to enter,
// and a second card form on the same intent would only fail. The ticket view waits instead.
const paidFor = (p: Payment) =>
  p.status === 'processing' || p.status === 'requires_capture' || p.status === 'succeeded';

// The pass is a JWT; reading its exp locally saves a 401 on the first hold after a reload.
function passLeftMs(pass: string) {
  try {
    const body = pass.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(body)) as { exp: number }).exp * 1000 - Date.now();
  } catch {
    return 0;
  }
}

// sessionStorage so a reload keeps the pass, and a second tab has to queue for its own.
function readPass(showId: string) {
  try {
    const pass = sessionStorage.getItem(passKey(showId));
    return pass && passLeftMs(pass) > 30_000 ? pass : null;
  } catch {
    return null;
  }
}

function writePass(showId: string, pass: string | null) {
  try {
    if (pass) sessionStorage.setItem(passKey(showId), pass);
    else sessionStorage.removeItem(passKey(showId));
  } catch {}
}

// Stripe sends the fan back here after a redirect-based method, with the outcome in the URL.
function takeBankReturn() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('redirect_status');
  if (status) window.history.replaceState(null, '', window.location.pathname);
  return status;
}

export function ShowFlow({ showId }: { showId: string }) {
  const t = useTranslations();
  const format = useFormatter();
  const names = useSeatNames();
  const [phase, setPhase] = useState<Phase>('loading');
  const [bootError, setBootError] = useState<'guests' | null>(null);
  const [boot, setBoot] = useState(0);
  const [show, setShow] = useState<Show | null>(null);
  const [pass, setPass] = useState<string | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [looking, setLooking] = useState<{ id: string; at: DOMRect } | null>(null);
  const phone = useMedia(PHONE);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acted, setActed] = useState(false);
  const [lapsed, setLapsed] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  // Which view replaced the one the fan was on, so that view takes focus.
  const [arrived, setArrived] = useState<'queue' | 'seats' | null>(null);

  const live = useLiveSeats(showId, phase === 'seats');
  const rows = live?.rows;
  const status = live?.status;
  const seats = useMemo(() => (rows && status ? seatViews(rows, status) : []), [rows, status]);

  const say = (text: string, error = false) => setNote({ text, error });
  const sayRef = useRef(say);
  sayRef.current = say;

  const clearHold = () => {
    setHold(null);
    setPayment(null);
    setLapsed(false);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await ensureFan();
        const [s, tickets, h] = await Promise.all([
          getShow(showId),
          myTickets(showId),
          myHold(showId),
        ]);
        if (!alive) return;
        setShow(s);
        // Race shows are the bots' store: the stub's pay route refuses humans in production.
        if (s.kind === 'race') return setPhase('race');
        if (tickets.length) return setPhase('tickets');
        if (h) {
          setHold(h);
          if (h.status === 'paying') {
            // Same hold, same intent: /pay hands back the client secret it already made.
            const p = await pay(h.holdId);
            if (!alive) return;
            const back = takeBankReturn();
            if (back === 'succeeded' || paidFor(p)) {
              await confirmed(h.holdId);
              return alive && setPhase('tickets');
            }
            setPayment(p);
          }
          setPass(readPass(showId));
          return setPhase('seats');
        }
        const kept = readPass(showId);
        setPass(kept);
        setPhase(kept ? 'seats' : 'queue');
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) return setPhase('missing');
        if (e instanceof ApiError && e.status === 429) setBootError('guests');
        setPhase(savedTickets(showId)?.tickets.length ? 'tickets' : 'down');
      }
    })();
    return () => {
      alive = false;
    };
  }, [showId, boot]);

  // At zero the hold may be gone (swept), extended (the bank is still deciding) or sold.
  useEffect(() => {
    if (!lapsed) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const h = await myHold(showId);
        if (!alive) return;
        if (!h) {
          if ((await myTickets(showId)).length) return alive && setPhase('tickets');
          setHold(null);
          setPayment(null);
          setLapsed(false);
          return sayRef.current(t('hold.expired'), true);
        }
        const until = h.status === 'paying' ? h.payingUntil : h.heldUntil;
        if (until && Date.parse(until) > Date.now()) {
          setHold(h);
          return setLapsed(false);
        }
      } catch {}
      if (alive) timer = setTimeout(check, LAPSE_POLL_MS);
    };
    timer = setTimeout(check, LAPSE_POLL_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [lapsed, showId, t]);

  const mine = new Set(hold?.seatIds ?? []);
  const pickedSet = new Set(picked);
  const lookOf = (s: SeatView): SeatLook => {
    if (mine.has(s.id) && s.status !== 'sold') return hold!.status === 'paying' ? 'paying' : 'yours';
    // Being held right now by this fan: the socket can report the seat held before the hold's
    // own answer arrives, and it must not read as someone else's for that moment.
    if (busy && pickedSet.has(s.id) && s.status === 'held') return 'picked';
    if (s.status === 'free') return pickedSet.has(s.id) ? 'picked' : 'free';
    return s.status === 'sold' ? 'sold' : 'held';
  };
  const pickedViews = seats.filter((s) => pickedSet.has(s.id));
  const holdViews = seats.filter((s) => mine.has(s.id));

  // A picked seat someone else just held: drop it and say so, rather than let the hold fail.
  const lost = busy ? [] : pickedViews.filter((s) => s.status !== 'free');
  const lostIds = lost.map((s) => s.id).join(',');
  const lostText = lost.length ? t('pick.lost', { seat: names.list(lost) }) : '';
  useEffect(() => {
    if (!lostIds) return;
    const gone = lostIds.split(',');
    setPicked((p) => p.filter((id) => !gone.includes(id)));
    sayRef.current(lostText);
  }, [lostIds, lostText]);

  const toggle = (seat: SeatView) => {
    const look = lookOf(seat);
    if (hold) return say(t('pick.hasHold'));
    if (look === 'picked') return setPicked(picked.filter((id) => id !== seat.id));
    if (look !== 'free') {
      return say(t('pick.unavailable', { seat: names.short(seat), state: t(`map.state.${look}`) }));
    }
    if (picked.length >= MAX_SEATS) return say(t('pick.limit'), true);
    setPicked([...picked, seat.id]);
  };

  const backToQueue = (notice?: string) => {
    writePass(showId, null);
    setPass(null);
    if (notice) say(notice, true);
    setArrived('queue');
    setPhase('queue');
  };

  const take = async (chosen: SeatView[]) => {
    if (!pass) return backToQueue(t('queue.passExpired'));
    setBusy(true);
    try {
      const h = await takeHold(showId, chosen.map((s) => s.id), pass);
      setHold({ ...h, status: 'held', payingUntil: null });
      setPicked([]);
      setActed(true);
      const min = Math.round((Date.parse(h.heldUntil) - Date.now()) / 60_000);
      say(t('hold.held', { seats: names.list(chosen), min }));
    } catch (e) {
      if (!(e instanceof ApiError)) return say(t('errors.network'), true);
      if (e.status === 401) return backToQueue(t('queue.passExpired'));
      const code = e.body.error;
      if (code === 'taken') {
        const ids = e.body.seatIds?.length ? e.body.seatIds : chosen.map((s) => s.id);
        const lost = chosen.filter((s) => ids.includes(s.id));
        setPicked((p) => p.filter((id) => !ids.includes(id)));
        void live?.refetch();
        return say(t('errors.taken', { count: lost.length, seats: names.list(lost) }), true);
      }
      if (code === 'active_hold') {
        if (await resumeMine()) return;
        return say(t('errors.active_hold'), true);
      }
      say(t(code === 'too_many' ? 'errors.too_many' : 'errors.network'), true);
    } finally {
      setBusy(false);
    }
  };

  const startPaying = async () => {
    if (!hold) return;
    setBusy(true);
    try {
      setPayment(await pay(hold.holdId));
      setHold((await myHold(showId)) ?? { ...hold, status: 'paying' });
      setActed(true);
      setNote(null);
    } catch (e) {
      const code = e instanceof ApiError ? e.body.error : undefined;
      if (code === 'expired' || code === 'not_active') {
        clearHold();
        return say(t(`errors.${code}`), true);
      }
      say(t(code === 'too_many_checkouts' ? 'errors.checkouts' : 'errors.network'), true);
    } finally {
      setBusy(false);
    }
  };

  const release = async () => {
    if (!hold) return;
    setBusy(true);
    try {
      await releaseHold(hold.holdId);
      clearHold();
      say(t('hold.released'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await resumeMine();
      else say(t('errors.network'), true);
    } finally {
      setBusy(false);
    }
  };

  const toTickets = async (holdId: string) => {
    // Only a nudge: finish asks the provider itself, and the webhook would get there anyway.
    await confirmed(holdId).catch(() => {});
    setNote(null);
    setPhase('tickets');
  };

  // A hold this tab did not know about: another tab took it, or started paying for it. The
  // same hold has the same intent, so /pay hands back what it already made; without it the
  // fan would see the hold with no way to pay. True when it went to the tickets instead.
  const resume = async (h: Hold | null) => {
    setHold(h);
    if (h?.status !== 'paying') return false;
    const p = await pay(h.holdId);
    if (paidFor(p)) {
      await toTickets(h.holdId);
      return true;
    }
    setPayment(p);
    return false;
  };

  // Called from catch blocks, where a throw would be an unhandled rejection and the fan
  // would see nothing. True when there is nothing more to say: it went to the tickets, or
  // the failure has been said.
  const resumeMine = async () => {
    try {
      return await resume(await myHold(showId));
    } catch {
      say(t('errors.network'), true);
      return true;
    }
  };

  const stubPay = async () => {
    if (!hold || !payment) return;
    setBusy(true);
    try {
      await stubAuthorize(payment.clientSecret);
    } catch (e) {
      // 409: this intent was already authorized, before a reload.
      if (!(e instanceof ApiError && e.status === 409)) {
        setBusy(false);
        return say(t('errors.network'), true);
      }
    }
    await toTickets(hold.holdId);
    setBusy(false);
  };

  const dropped = () => {
    clearHold();
    say(t('pay.dropped'), true);
    const kept = readPass(showId);
    if (kept) {
      setPass(kept);
      setArrived('seats');
      setPhase('seats');
    } else backToQueue();
  };

  // The card is placed from the seat's box at the moment it was looked at; once the page
  // scrolls that box is somewhere else.
  useEffect(() => {
    if (!looking) return;
    const away = () => setLooking(null);
    addEventListener('scroll', away, { passive: true, once: true });
    return () => removeEventListener('scroll', away);
  }, [looking]);
  const lookedAt = looking ? seats.find((s) => s.id === looking.id) : undefined;

  const saved = phase === 'tickets' && !show ? savedTickets(showId)?.show : null;
  const title = show?.title ?? saved?.title;

  return (
    <div className={styles.flow}>
      <header className={styles.head}>
        <h1>{title ?? ' '}</h1>
        {show && (
          <p className={styles.meta}>
            {t('show.meta', {
              venue: show.venue.name,
              date: format.dateTime(new Date(show.startsAt), { dateStyle: 'full', timeStyle: 'short' }),
            })}
          </p>
        )}
        {(phase === 'seats' || phase === 'tickets') && (
          <Steps at={phase === 'tickets' ? 'ticket' : hold ? 'pay' : 'seats'} />
        )}
      </header>

      <p role="status" className={note?.error ? styles.error : styles.note}>
        {note?.text}
      </p>

      {phase === 'loading' && <p className={styles.muted}>{t('show.loading')}</p>}
      {phase === 'missing' && <p>{t('show.notFound')}</p>}
      {phase === 'race' && (
        <p>
          {t('show.race')} <Link href="/">{t('show.backToRace')}</Link>
        </p>
      )}
      {phase === 'down' && (
        <div className={styles.down}>
          <p>{bootError ? t('errors.guests') : t('show.down')}</p>
          <button
            type="button"
            onClick={() => {
              setBootError(null);
              setPhase('loading');
              setBoot((n) => n + 1);
            }}
          >
            {t('show.retry')}
          </button>
        </div>
      )}

      {phase === 'queue' && show && (
        <QueueView
          showId={showId}
          onSaleAt={show.onSaleAt}
          focusHeading={arrived === 'queue'}
          onAdmitted={(p) => {
            writePass(showId, p);
            setPass(p);
            say(t('queue.admitted'));
            setArrived('seats');
            setPhase('seats');
          }}
        />
      )}

      {phase === 'seats' &&
        (live ? (
          <div className={styles.seats}>
            <div className={styles.map}>
              <SeatMap
                seats={seats}
                lookOf={lookOf}
                onToggle={toggle}
                focusHeading={arrived === 'seats' && !hold}
                onSeatFocus={(s, el, how) => {
                  setLooking(s && el ? { id: s.id, at: el.getBoundingClientRect() } : null);
                  // A tapped seat's card is in the sheet, so the sheet comes up. Not for a mouse
                  // or the arrow keys in a narrow window: it would cover the seat being looked at.
                  if (phone && s && how === 'touch') setSheetOpen(true);
                }}
              />
              <p className={styles.prices}>
                {t('map.prices')}:{' '}
                {show?.prices.map((p) => `${p.label} ${names.money(p.cents)}`).join(' · ')}
              </p>
            </div>
            <div className={styles.side}>
              <Sheet
                phone={phone}
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                summary={
                  <>
                    <span>
                      {hold
                        ? t('sheet.held', { count: holdViews.length })
                        : pickedViews.length
                          ? t('sheet.picked', { count: pickedViews.length })
                          : t('sheet.none')}
                    </span>
                    <span className={styles.sum}>
                      {names.money(totalCents(hold ? holdViews : pickedViews))}
                    </span>
                  </>
                }
              >
              {phone && lookedAt && <SeatCard seat={lookedAt} look={lookOf(lookedAt)} />}
              {hold ? (
                <PayStep
                  hold={hold}
                  totalMs={(hold.status === 'paying' ? show?.payingMs : show?.holdMs) ?? 0}
                  seats={holdViews}
                  payment={payment}
                  busy={busy}
                  focusOnMount={acted}
                  onPay={startPaying}
                  onRelease={release}
                  onStubPay={stubPay}
                  onCardPaid={() => void toTickets(hold.holdId)}
                  onCardError={(reason) => say(t('pay.declined', { reason }), true)}
                  onLapse={() => setLapsed(true)}
                  announce={say}
                />
              ) : (
                <SeatList
                  seats={seats}
                  picked={pickedViews}
                  busy={busy}
                  onTake={take}
                  onClear={() => setPicked([])}
                />
              )}
              </Sheet>
            </div>
          </div>
        ) : (
          <p className={styles.muted}>{t('show.loading')}</p>
        ))}

      {phase === 'seats' && lookedAt && !phone && (
        <SeatCard seat={lookedAt} look={lookOf(lookedAt)} anchor={looking!.at} />
      )}

      {phase === 'tickets' && <TicketView showId={showId} show={show} onDropped={dropped} />}
    </div>
  );
}
