'use client';

/**
 * The camera check, before the tasks of a lab session in which the participant agreed to webcam
 * features. It turns the camera on, shows the picture (to the participant only) and whether a face
 * is found, and lets them continue with the camera or without it. Loaded only in that case.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { Dictionary } from '../../i18n/language';
import { FaceError, FaceSensor } from '../../lib/signals/face/sensor';
import { Alert } from '../ui/alert';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/spinner';
import { StateCard } from '../ui/state-card';

type Check =
  | { kind: 'intro' }
  | { kind: 'opening' }
  | { kind: 'on'; sensor: FaceSensor }
  | { kind: 'failed'; code: string; message: string };

/** What to do about each camera problem. */
function cameraAdvice(code: string, message: string, t: Dictionary): string {
  const advice: Partial<Record<string, string>> = t.camera.advice;
  return advice[code] ?? t.camera.otherProblem(message);
}

/** A frame darker than this makes the face hard to find. */
const DARK = 0.15;

export function CameraCheck({
  blendshapes,
  onDone,
}: {
  blendshapes: boolean;
  /** With the running sensor, or null to go on without the camera. */
  onDone: (sensor: FaceSensor | null) => void;
}): ReactNode {
  const t = useT();
  const [check, setCheck] = useState<Check>({ kind: 'intro' });
  const [face, setFace] = useState<boolean | null>(null);
  const [dark, setDark] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);
  /** The sensor that has not been handed on yet: stopped if the check goes away. */
  const owned = useRef<FaceSensor | null>(null);
  const opening = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      opening.current?.abort();
      void owned.current?.stop();
    },
    [],
  );

  const sensor = check.kind === 'on' ? check.sensor : null;
  useEffect(() => {
    if (!sensor) return;
    if (preview.current) {
      preview.current.srcObject = sensor.stream;
      void preview.current.play().catch(() => undefined);
    }
    return sensor.subscribe((result) => {
      setFace(result.face);
      setDark(result.brightness < DARK);
    });
  }, [sensor]);

  const start = async (): Promise<void> => {
    setCheck({ kind: 'opening' });
    setFace(null);
    const controller = new AbortController();
    opening.current = controller;
    try {
      const opened = await FaceSensor.open({ blendshapes, signal: controller.signal });
      owned.current = opened;
      setCheck({ kind: 'on', sensor: opened });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof FaceError ? error.code : 'engine';
      const message = error instanceof Error ? error.message : String(error);
      setCheck({ kind: 'failed', code, message });
    }
  };

  const withoutCamera = (): void => {
    opening.current?.abort();
    const running = owned.current;
    owned.current = null;
    void running?.stop();
    onDone(null);
  };

  const withoutButton = (
    <button type="button" className="ghost" onClick={withoutCamera}>
      <Icon name="camera-off" /> {t.camera.without}
    </button>
  );

  return (
    <StateCard
      icon="camera"
      title={t.camera.title}
      actions={
        check.kind === 'intro' ? (
          <>
            <button type="button" className="primary" onClick={() => void start()}>
              <Icon name="camera" /> {t.camera.turnOn}
            </button>
            {withoutButton}
          </>
        ) : check.kind === 'opening' ? (
          withoutButton
        ) : check.kind === 'on' ? (
          <>
            <button
              type="button"
              className="primary"
              onClick={() => {
                owned.current = null;
                onDone(check.sensor);
              }}
            >
              {t.common.continue} <Icon name="arrow-right" />
            </button>
            {withoutButton}
          </>
        ) : (
          <>
            <button type="button" className="primary" onClick={() => void start()}>
              <Icon name="refresh" /> {t.common.tryAgain}
            </button>
            {withoutButton}
          </>
        )
      }
    >
      <p>{t.camera.intro}</p>
      {check.kind === 'opening' && (
        <p className="saving" role="status">
          <Spinner /> {t.camera.starting}
        </p>
      )}
      {check.kind === 'on' && (
        <>
          <video
            ref={preview}
            className="camera-preview"
            muted
            playsInline
            aria-label={t.camera.preview}
          />
          <p className="camera-face" role="status" data-face={face === true}>
            {face === null ? t.camera.looking : face ? t.camera.found : t.camera.notFound}
          </p>
          {dark && <p className="subtle">{t.camera.dark}</p>}
        </>
      )}
      {check.kind === 'failed' && (
        <Alert tone="error" title={t.camera.failedTitle}>
          {cameraAdvice(check.code, check.message, t)} {t.camera.alsoWithout}
        </Alert>
      )}
    </StateCard>
  );
}
