'use client';

import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';

import { barPath, barStep, clock, HEIGHT, roundStep, WIDTH } from './draw';
import type { Band, Lanes, Marker } from './lanes';
import { BAND_TEXT } from './lanes';

/**
 * A session or a group on a zoomable timeline, adapted from the study kit: zoom with the buttons
 * or by dragging over a part, scroll sideways, and point at a moment to see what happened just
 * before.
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

export function Timeline({ data, legend }: { data: Lanes; legend: ReactNode }): ReactNode {
  const { durationMs, lanes, shade } = data;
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

  const lastBefore = lanes
    .flatMap((lane) =>
      (lane.markers ?? []).map((m) => ({
        t: m.t,
        what: lane.what ? lane.what(m) : `${lane.label}: ${m.label}`,
      })),
    )
    .filter((m) => m.t <= moment)
    .reduce<{ t: number; what: string } | undefined>(
      (a, m) => (!a || m.t >= a.t ? m : a),
      undefined,
    );
  const now = (b: Band): boolean => b.start <= moment && moment < b.end;
  const during = [
    ...new Set([
      ...shade.filter(now).map((b) => BAND_TEXT[b.kind]),
      ...lanes.flatMap((lane) =>
        (lane.bands ?? [])
          .filter(now)
          .map((b) => (lane.member ? `${lane.label} ${BAND_TEXT[b.kind]}` : BAND_TEXT[b.kind])),
      ),
    ]),
  ];
  const tick = roundStep(span / 6);
  const ticks = Array.from(
    { length: Math.max(0, Math.floor((start + span) / tick) - Math.ceil(start / tick) + 1) },
    (_, i) => (Math.ceil(start / tick) + i) * tick,
  );
  const everything = span >= durationMs;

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
              <div
                className="lane"
                key={lane.id}
                data-lane={lane.id}
                data-colour={lane.member?.toLowerCase()}
              >
                <strong>{lane.label}</strong>
                <span>{lane.count.toLocaleString('en')}</span>
                <div className="plot" {...pointer}>
                  {!lane.bandsOnly && <Bands bands={shade} start={start} span={span} />}
                  {lane.bands && (
                    <Bands
                      bands={lane.bands}
                      start={start}
                      span={span}
                      labelled={lane.bandsOnly === true || lane.member !== undefined}
                    />
                  )}
                  {lane.edits && (
                    <svg
                      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        className="bars"
                        d={barPath(lane.edits, start, start + span, barStep(span))}
                      />
                    </svg>
                  )}
                  {lane.markers && <Markers markers={lane.markers} start={start} span={span} />}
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
      <p className="legend muted">{legend}</p>
    </figure>
  );
}

/** What the colours of a session's timeline mean. */
export function SessionLegend({
  group,
  estimates = false,
}: {
  group: boolean;
  estimates?: boolean;
}): ReactNode {
  return (
    <>
      Shaded: <i data-kind="hidden" /> tab hidden or page closed <i data-kind="offline" /> offline{' '}
      <i data-kind="idle" /> idle (30 s or more without typing)
      {group && (
        <>
          {' '}
          <i data-kind="apart" /> not connected to the group
        </>
      )}
      . Runs: <i data-kind="passed" /> all tests passed <i data-kind="failed" /> tests failed{' '}
      <i data-kind="error" /> error or time limit. Support{group && ' and prompts'}:{' '}
      <i data-kind="delivered" /> shown <i data-kind="trigger" /> logged only or held back by a
      limit.
      {estimates && (
        <>
          {' '}
          Estimates (never shown to the participant): <i data-kind="struggling" /> struggling{' '}
          <i data-kind="not_struggling" /> not struggling <i data-kind="unknown" /> no estimate.
        </>
      )}
    </>
  );
}

/** What the colours of a group's timeline mean. */
export function GroupLegend(): ReactNode {
  return (
    <>
      Each member’s lane shows their typing and the runs they started; a member who answered
      check-ins or rated hints has a self-reports lane under it. Shaded: <i data-kind="hidden" />{' '}
      tab hidden or page closed <i data-kind="offline" /> offline <i data-kind="apart" /> not
      connected to the group. Runs: <i data-kind="passed" /> all tests passed{' '}
      <i data-kind="failed" /> tests failed <i data-kind="error" /> error or time limit. Prompts and
      support: <i data-kind="delivered" /> shown <i data-kind="trigger" /> logged only or held back
      by a limit.
    </>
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
