import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dueInDays } from '../lib/kanbanCards';
import { clientsOn } from '../lib/crm';
import './CrmDayPlan.css';

// The height of the plan, in px: the blue bar, and the line the green one is to reach.
const GOAL = 76;
// Past the plan the green bar keeps growing, up to half as high again.
const MAX_RATIO = 1.5;
// Room above the bars for their numbers.
const HEADROOM = 22;
// The gap kept between the plan and a client card open beside it.
const PANEL_GAP = 16;
const BURST_MS = 1700;
const CHEER_MS = 2800;

const SPARKS = Array.from({ length: 9 }, (_, i) => {
  const angle = (-165 + (i * 150) / 8) * (Math.PI / 180);
  const reach = 15 + ((i * 7) % 3) * 6;
  return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, delay: (i % 3) * 30 };
});

const CONFETTI_COLORS = ['#34d399', '#5a86ee', '#fbbf24', '#f472b6', '#a78bfa', '#ffffff'];
const CONFETTI = Array.from({ length: 24 }, (_, i) => {
  const r = (n) => {
    const x = Math.sin((i + 1) * 12.9898 * n) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    dx: (r(1) - 0.35) * 170,
    dy: -(45 + r(2) * 75),
    fall: 60 + r(3) * 60,
    spin: (r(4) - 0.5) * 1000,
    delay: Math.round(r(5) * 140),
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    round: i % 3 === 0,
  };
});

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Today, kept up to date past midnight. */
function useToday() {
  const [today, setToday] = useState(() => dueInDays(0));
  useEffect(() => {
    const t = setInterval(() => setToday(dueInDays(0)), 60_000);
    return () => clearInterval(t);
  }, []);
  return today;
}

/**
 * The plan of the day against its fact, in the corner of a CRM board: a blue
 * bar that is the plan, a green one that rises with every client got hold of
 * today. Each one makes it spring up with sparks and a «+1»; reaching the plan
 * sets off confetti.
 */
export function CrmDayPlan({ plan, touches, loaded, raised = false, onOpen }) {
  const today = useToday();
  const fact = useMemo(() => clientsOn(touches, today), [touches, today]);
  const ratio = plan > 0 ? fact / plan : 0;
  const done = fact >= plan;
  const pct = Math.round(ratio * 100);

  // Grows in from nothing once it is on screen.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  // A burst for every rise of the fact once the touches are in; it plays out and goes.
  const [seen, setSeen] = useState({ fact, loaded });
  const [bursts, setBursts] = useState([]);
  if (fact !== seen.fact || loaded !== seen.loaded) {
    setSeen({ fact, loaded });
    if (seen.loaded && loaded && fact > seen.fact) {
      const reached = seen.fact < plan && fact >= plan;
      setBursts((list) => [...list, { id: (list.at(-1)?.id ?? 0) + 1, n: fact - seen.fact, reached }]);
    }
  }
  useEffect(() => {
    if (!bursts.length) return undefined;
    const t = setTimeout(() => setBursts((list) => list.slice(1)), bursts[0].reached ? CHEER_MS : BURST_MS);
    return () => clearTimeout(t);
  }, [bursts]);

  const rootRef = useRef(null);
  const fillRef = useRef(null);
  const numRef = useRef(null);
  const last = bursts.at(-1);
  useEffect(() => {
    if (!last || reducedMotion()) return;
    // Jelly: squashed by the hit, then wobbling back to its shape.
    fillRef.current?.animate(
      [
        { transform: 'scale(1, 1)' },
        { transform: 'scale(1.35, 0.88)', offset: 0.16 },
        { transform: 'scale(0.84, 1.1)', offset: 0.4 },
        { transform: 'scale(1.07, 0.96)', offset: 0.64 },
        { transform: 'scale(0.98, 1.01)', offset: 0.84 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: 700, easing: 'ease-out' },
    );
    numRef.current?.animate(
      [
        { transform: 'translateX(-50%) scale(1)' },
        { transform: 'translateX(-50%) translateY(-5px) scale(1.5)', color: '#34d399', offset: 0.3 },
        { transform: 'translateX(-50%) scale(1)' },
      ],
      { duration: 650, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
    );
    if (last.reached) {
      rootRef.current?.animate(
        [
          { boxShadow: '0 0 0 0 rgba(52, 211, 153, 0)' },
          { boxShadow: '0 0 0 5px rgba(52, 211, 153, 0.35), 0 0 36px 6px rgba(52, 211, 153, 0.5)', offset: 0.25 },
          { boxShadow: '0 0 0 0 rgba(52, 211, 153, 0)' },
        ],
        { duration: 1600, easing: 'ease-out' },
      );
    }
  }, [last]);

  // Over an open client card the plan stays in sight, as long as the card
  // leaves it room: the touches made there are what it counts.
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    if (!raised) return undefined;
    const check = () => {
      const r = rootRef.current?.getBoundingClientRect();
      if (!r) return;
      // The card slides in, so its place is read without the slide.
      const edge = document.querySelector('.kanban-panel')?.offsetLeft ?? window.innerWidth;
      setFits(r.right + PANEL_GAP <= edge);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [raised]);
  const above = raised && fits;

  const fillHeight = ready ? Math.min(ratio, MAX_RATIO) * GOAL : 0;
  const celebrating = bursts.some((b) => b.reached);

  return (
    <button
      type="button"
      ref={rootRef}
      className={['crm-plan', done && 'crm-plan--done', ready && 'crm-plan--ready', above && 'crm-plan--above']
        .filter(Boolean).join(' ')}
      tabIndex={above ? -1 : undefined}
      onClick={onOpen}
      title={`План на сегодня: ${plan}. Сделано: ${fact} (${pct}%)`}
      aria-label={`План на сегодня: ${plan}. Сделано: ${fact}, ${pct}%`}
    >
      <span
        className="crm-plan__chart"
        style={{ '--goal': `${GOAL}px`, height: `${Math.max(GOAL, fillHeight) + HEADROOM}px` }}
      >
        <span className="crm-plan__goal" aria-hidden />

        <span className="crm-plan__col crm-plan__col--plan">
          <span className="crm-plan__bar" style={{ height: ready ? `${GOAL}px` : 0 }}>
            {done && (
              <span className="crm-plan__badge" aria-hidden>
                <svg viewBox="0 0 16 16">
                  <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}
          </span>
          <span className="crm-plan__num" style={{ bottom: `${(ready ? GOAL : 0) + 4}px` }}>{plan}</span>
        </span>

        <span className="crm-plan__col crm-plan__col--fact">
          <span className="crm-plan__fill" ref={fillRef} style={{ height: `${fillHeight}px` }}>
            <span className="crm-plan__clip" aria-hidden>
              <span className="crm-plan__bubbles">
                <i /><i /><i /><i />
              </span>
              {last && <span key={last.id} className="crm-plan__glint" />}
            </span>
            <span className="crm-plan__crest" aria-hidden>
              {bursts.map((b) => (
                <span key={b.id} className="crm-plan__burst">
                  <span className="crm-plan__ring" />
                  {SPARKS.map((s, i) => (
                    <span
                      key={i}
                      className="crm-plan__spark"
                      style={{ '--dx': `${s.dx}px`, '--dy': `${s.dy}px`, animationDelay: `${s.delay}ms` }}
                    />
                  ))}
                  <span className="crm-plan__plus">{`+${b.n}`}</span>
                </span>
              ))}
            </span>
          </span>
          <span className="crm-plan__num crm-plan__num--fact" ref={numRef} style={{ bottom: `${fillHeight + 4}px` }}>
            {fact}
          </span>
        </span>

        {bursts.filter((b) => b.reached).map((b) => (
          <span key={b.id} className="crm-plan__confetti" aria-hidden>
            {CONFETTI.map((c, i) => (
              <span
                key={i}
                className={`crm-plan__piece ${c.round ? 'crm-plan__piece--round' : ''}`}
                style={{
                  '--dx': `${c.dx}px`,
                  '--dy': `${c.dy}px`,
                  '--fall': `${c.fall}px`,
                  '--spin': `${c.spin}deg`,
                  background: c.color,
                  animationDelay: `${c.delay}ms`,
                }}
              />
            ))}
          </span>
        ))}
      </span>

      <span className="crm-plan__legend" aria-hidden>
        <span>План</span>
        <span>Факт</span>
      </span>
      <span className="crm-plan__pct" aria-hidden>{`${pct}%`}</span>
      {celebrating && <span className="crm-plan__cheer" aria-hidden>План выполнен!</span>}
    </button>
  );
}
