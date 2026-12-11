'use client';

import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';

import { barPath, barStep, clock, HEIGHT, roundStep, WIDTH } from './draw';
import type { Band, Marker, TimelineData } from './lanes';

/**
 * One session on a zoomable timeline, adapted from the study kit: zoom with the buttons or by
 * dragging over a part, scroll sideways, and point at a moment to see what happened just before.
 */

const MAX_ZOOM = 5000;
const MIN_SPAN_MS = 200;
const clamp = (x: number, low: number, high: number): number => Math.max(low, Math.min(high, x));

interface View {
  start: number;
  span: number;
  moment: number;
  target: { start: number; span: number };
}

const BAND_TEXT: Record<Band['kind'], string> = {
  hidden: 'tab hidden',
  offline: 'offline',
  idle: 'idle',
};

export function Timeline({ data }: { data: TimelineData }): ReactNode {
  const { durationMs } = data;
  const [view, setView] = useState<View>({
    start: 0,
    span: durationMs,
    moment: 0,
    target: { start: 0, span: durationMs },
  });
  const { start, span, moment, target } = view;
  const scroller = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);

  const show = (from: number, to: number): void => {
    const shortest = Math.min(durationMs, Math.max(MIN_SPAN_MS, durationMs / MAX_ZOOM));
    const nextSpan = clamp(to - from, shortest, durationMs);
    const next = clamp((from + to - nextSpan) / 2, 0, durationMs - nextSpan);
    setView((v) => ({
      start: next,
      span: nextSpan,
      moment: clamp(v.moment, next, next + nextSpan),
      target: { start: next, span: nextSpan },
    }));
  };
  const pick = (t: number): void => {
    setView((v) => ({ ...v, moment: t }));
  };

  // Scrolling moves the view; zooming or resizing changes how far there is to scroll.
  const at = useRef({ start: 0, width: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    at.current.start = target.start;
    const scroll = (): void => {
      at.current.width = el.scrollWidth;
      el.scrollLeft = (at.current.start / durationMs) * el.scrollWidth;
    };
    scroll();
    const observer = new ResizeObserver(scroll);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [target, durationMs]);

  const zoom = (factor: number): void => {
    const next = span * factor;
    const from = moment - ((moment - start) / span) * next;
    show(from, from + next);
  };
  const timeAt = (event: PointerEvent<HTMLElement>): number => {
    const box = event.currentTarget.getBoundingClientRect();
    return start + clamp((event.clientX - box.left) / box.width, 0, 1) * span;
  };
  const pointer = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const t = timeAt(event);
      pick(t);
      if (event.pointerType === 'touch' || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragged(t);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      pick(timeAt(event));
    },
    onPointerUp: () => {
      if (dragged !== null && Math.abs(moment - dragged) > span / 100) {
        show(Math.min(dragged, moment), Math.max(dragged, moment));
      }
      setDragged(null);
    },
    onPointerCancel: () => {
      setDragged(null);
    },
  };

  const left = (t: number): string => `${String(((t - start) / span) * 100)}%`;
  const over = (
    <>
      {dragged !== null && (
        <i
          className="selection"
          style={{
            left: left(Math.min(dragged, moment)),
            width: `${String((Math.abs(moment - dragged) / span) * 100)}%`,
          }}
        />
      )}
      <i className="cursor" style={{ left: left(moment) }} />
    </>
  );

  const lastBefore = [
    ...data.tasks.map((m) => ({ ...m, what: `opened task ${m.label}` })),
    ...data.runs.map((m) => ({ ...m, what: `run (${m.label})` })),
    ...data.checkins.map((m) => ({
      ...m,
      what: m.kind === 'questionnaire' ? m.label : `check-in ${m.kind}: ${m.label}`,
    })),
    ...data.support.map((m) => ({ ...m, what: `support: ${m.label}` })),
  ]
    .filter((m) => m.t <= moment)
    .reduce<{ t: number; what: string } | undefined>(
      (a, m) => (!a || m.t >= a.t ? m : a),
      undefined,
    );
  const during = [
    ...new Set(
      data.bands.filter((b) => b.start <= moment && moment < b.end).map((b) => BAND_TEXT[b.kind]),
    ),
  ];
  const tick = roundStep(span / 6);
  const ticks = Array.from(
    { length: Math.max(0, Math.floor((start + span) / tick) - Math.ceil(start / tick) + 1) },
    (_, i) => (Math.ceil(start / tick) + i) * tick,
  );
  const everything = span >= durationMs;
  const pageBands = data.bands.filter((b) => b.kind !== 'idle');

  const lanes: { id: string; label: string; count: number; body: ReactNode }[] = [
    {
      id: 'tasks',
      label: 'Tasks',
      count: data.tasks.length,
      body: <Markers markers={data.tasks} start={start} span={span} />,
    },
    {
      id: 'edits',
      label: 'Typing',
      count: data.edits.length,
      body: (
        <>
          <Bands bands={data.bands.filter((b) => b.kind === 'idle')} start={start} span={span} />
          <svg
            viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path className="bars" d={barPath(data.edits, start, start + span, barStep(span))} />
          </svg>
        </>
      ),
    },
    {
      id: 'runs',
      label: 'Runs',
      count: data.runs.length,
      body: <Markers markers={data.runs} start={start} span={span} />,
    },
    {
      id: 'checkins',
      label: 'Self-reports',
      count: data.checkins.filter((m) => m.kind === 'shown' || m.kind === 'questionnaire').length,
      body: <Markers markers={data.checkins} start={start} span={span} />,
    },
    {
      id: 'support',
      label: 'Support',
      count: data.support.filter((m) => m.kind === 'delivered' || m.kind === 'trigger').length,
      body: <Markers markers={data.support} start={start} span={span} />,
    },
    {
      id: 'page',
      label: 'Page',
      count: pageBands.length,
      body: <Bands bands={pageBands} start={start} span={span} labelled />,
    },
  ];

  return (
    <figure className="timeline">
      <div className="toolbar">
        <figcaption>
          <strong>{clock(moment, span)}</strong>{' '}
          {[...during, lastBefore && `after ${lastBefore.what}`].filter(Boolean).join(', ')}
        </figcaption>
        <button
          type="button"
          onClick={() => {
            zoom(1 / 3);
          }}
        >
          Zoom in
        </button>
        <button
          type="button"
          disabled={everything}
          onClick={() => {
            zoom(3);
          }}
        >
          Zoom out
        </button>
        <button
          type="button"
          disabled={everything}
          onClick={() => {
            show(0, durationMs);
          }}
        >
          Show everything
        </button>
      </div>
      <div
        className="scroller"
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label="Timeline"
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.scrollWidth !== at.current.width) return;
          const next = clamp((el.scrollLeft / el.scrollWidth) * durationMs, 0, durationMs - span);
          at.current.start = next;
          setView((v) => ({ ...v, start: next }));
        }}
      >
        <div style={{ width: `${String((durationMs / span) * 100)}%` }}>
          <div className="window">
            {lanes.map((lane) => (
              <div className="lane" key={lane.id} data-lane={lane.id}>
                <strong>{lane.label}</strong>
                <span>{lane.count.toLocaleString('en')}</span>
                <div className="plot" {...pointer}>
                  {lane.id !== 'page' && <Bands bands={pageBands} start={start} span={span} />}
                  {lane.body}
                  {over}
                </div>
              </div>
            ))}
            <div className="ticks" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t} style={{ left: left(t) }}>
                  {clock(t, tick < 1000 ? span : Infinity)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="legend muted">
        Shaded: <i data-kind="hidden" /> tab hidden or page closed <i data-kind="offline" /> offline{' '}
        <i data-kind="idle" /> idle (30 s or more without typing). Runs: <i data-kind="passed" />{' '}
        all tests passed <i data-kind="failed" /> tests failed <i data-kind="error" /> error or time
        limit. Support: <i data-kind="delivered" /> hint given <i data-kind="trigger" /> trigger
        logged or held back by a limit.
      </p>
    </figure>
  );
}

interface Part {
  start: number;
  span: number;
}

const Bands = memo(function Bands({
  bands,
  start,
  span,
  labelled = false,
}: Part & { bands: Band[]; labelled?: boolean }) {
  return bands
    .filter((b) => b.end > start && b.start < start + span)
    .map((b) => {
      const from = Math.max(start, b.start);
      return (
        <i
          key={`${b.kind}-${String(b.start)}`}
          className="band"
          data-kind={b.kind}
          title={labelled ? BAND_TEXT[b.kind] : undefined}
          style={{
            left: `${String(((from - start) / span) * 100)}%`,
            width: `${String(((Math.min(start + span, b.end) - from) / span) * 100)}%`,
          }}
        />
      );
    });
});

const Markers = memo(function Markers({ markers, start, span }: Part & { markers: Marker[] }) {
  const visible = markers.filter((m) => m.t >= start && m.t <= start + span);
  const x = (t: number): number => ((t - start) / span) * 100;
  return visible.map((m, i) => {
    // A label only where there is room before the next marker.
    const room = x(visible[i + 1]?.t ?? start + span) - x(m.t);
    return (
      <span
        key={`${String(m.t)}-${String(i)}`}
        className="marker"
        data-kind={m.kind}
        style={{ left: `${String(x(m.t))}%` }}
      >
        {room > 8 && <span className="marker-label">{m.label}</span>}
      </span>
    );
  });
});
