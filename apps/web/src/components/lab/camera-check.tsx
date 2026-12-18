'use client';

/**
 * The camera check, before the tasks of a lab session in which the participant agreed to webcam
 * features. It turns the camera on, shows the picture (to the participant only) and whether a face
 * is found, and lets them continue with the camera or without it. Loaded only in that case.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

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
export function cameraAdvice(code: string, message: string): string {
  switch (code) {
    case 'permission-denied':
      return 'The browser was not allowed to use the camera. Allow the camera for this site (in the address bar) and try again.';
    case 'permission-denied-system':
      return "Your computer's settings do not let this browser use the camera. Allow it in the system's privacy settings and try again.";
    case 'not-found':
      return 'No camera was found.';
    case 'in-use':
      return 'The camera is in use by another app, or shows no picture. Close the other app and try again.';
    case 'insecure-context':
      return 'The camera works only when this page is opened over https.';
    case 'unsupported':
      return 'This browser cannot run the face analysis. A current Chrome, Edge, Firefox or Safari can.';
    default:
      return `The face analysis could not start (${message}).`;
  }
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
      <Icon name="camera-off" /> Continue without the camera
    </button>
  );

  return (
    <StateCard
      icon="camera"
      title="Camera check"
      actions={
        check.kind === 'intro' ? (
          <>
            <button type="button" className="primary" onClick={() => void start()}>
              <Icon name="camera" /> Turn on the camera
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
              Continue <Icon name="arrow-right" />
            </button>
            {withoutButton}
          </>
        ) : (
          <>
            <button type="button" className="primary" onClick={() => void start()}>
              <Icon name="refresh" /> Try again
            </button>
            {withoutButton}
          </>
        )
      }
    >
      <p>
        You agreed to webcam features in this study. While you work, this browser turns the camera
        picture into numbers, such as how often you blink and which way your head points, every 5
        seconds. The picture itself is never saved or sent.
      </p>
      {check.kind === 'opening' && (
        <p className="saving" role="status">
          <Spinner /> Starting the camera. The first time, the face analysis takes a moment to load.
        </p>
      )}
      {check.kind === 'on' && (
        <>
          <video
            ref={preview}
            className="camera-preview"
            muted
            playsInline
            aria-label="Your camera picture, shown only to you"
          />
          <p className="camera-face" role="status" data-face={face === true}>
            {face === null
              ? 'Looking for your face…'
              : face
                ? 'Your face is found. You can continue.'
                : 'No face found. Sit facing the camera, with your whole face in the picture.'}
          </p>
          {dark && <p className="subtle">The picture is dark: more light on your face helps.</p>}
        </>
      )}
      {check.kind === 'failed' && (
        <Alert tone="error" title="The camera could not start">
          {cameraAdvice(check.code, check.message)} You can also do the session without the camera.
        </Alert>
      )}
    </StateCard>
  );
}
