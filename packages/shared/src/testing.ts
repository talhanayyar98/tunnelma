/** Test helpers: valid sample data for every schema. Not for production code. */
import type { ClientEvent, EventType, PayloadOf } from './events';
import { SCHEMA_VERSION } from './events';
import { newId } from './ids';

const RUN_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b';
const CHECKIN_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6c';
const TRIGGER_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6d';
const HINT_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6e';
const QUESTIONNAIRE_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6f';
const MEMBER_A = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a71';
const MEMBER_B = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a72';
const MESSAGE_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a73';
const SCRIPT_TRIGGER_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a74';
const CALL_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a75';
const ESTIMATE_ID = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a76';

/** One valid payload per event type. */
export const SAMPLE_PAYLOADS: { [T in EventType]: PayloadOf<T> } = {
  'session.start': { sessionIndex: 1, taskIds: ['py-variables', 'py-loops'] },
  'session.end': { reason: 'finished' },
  'task.open': { taskId: 'py-variables', taskVersion: '0123456789ab', position: 1, total: 2 },
  'code.edit': {
    taskId: 'py-variables',
    docVersion: 3,
    changes: [
      { offset: 0, deleted: 0, inserted: 'x = 1' },
      { offset: 4, deleted: 1, inserted: '2' },
    ],
  },
  'code.snapshot': { taskId: 'py-variables', docVersion: 3, reason: 'run', code: 'x = 2\n' },
  'code.run': {
    taskId: 'py-variables',
    runId: RUN_ID,
    docVersion: 3,
    status: 'error',
    durationMs: 12.5,
    stdout: '',
    stdoutTruncated: false,
    stderr: 'NameError: name y is not defined',
    stderrTruncated: false,
  },
  'code.error': {
    taskId: 'py-variables',
    runId: RUN_ID,
    errorType: 'NameError',
    message: "name 'y' is not defined",
    line: 2,
  },
  'test.result': {
    taskId: 'py-variables',
    runId: RUN_ID,
    passed: 1,
    total: 2,
    tests: [
      { name: 'test_value', passed: true },
      { name: 'test_type', passed: false, message: 'x should be an int' },
    ],
  },
  'editor.focus': { taskId: 'py-variables', focused: true },
  'editor.idle': { taskId: 'py-variables', state: 'start', idleMs: 30_000 },
  'checkin.shown': {
    checkinId: CHECKIN_ID,
    trigger: 'failed_runs',
    reason: '3 failed runs in 2 min',
    taskId: 'py-variables',
  },
  'checkin.response': {
    checkinId: CHECKIN_ID,
    outcome: 'answered',
    itemId: 'confused',
    rtMs: 2_400,
  },
  'page.state': { state: 'hidden' },
  'clock.sync': {
    readings: [
      { offsetMs: 41.5, rttMs: 18 },
      { offsetMs: 40.2, rttMs: 12 },
    ],
    estimateMs: 40.2,
  },
  'support.trigger': {
    triggerId: TRIGGER_ID,
    rule: 'failed_runs',
    reason: '3 failed runs in 2 min',
    taskId: 'py-variables',
    outcome: 'delivered',
    hintId: HINT_ID,
  },
  'hint.shown': {
    hintId: HINT_ID,
    triggerId: TRIGGER_ID,
    taskId: 'py-variables',
    kind: 'task',
    hintIndex: 1,
    text: 'Which two variables give the minutes in a day?',
    why: '3 failed runs in 2 min',
  },
  'hint.rated': { hintId: HINT_ID, rating: 'helpful' },
  'hint.closed': { hintId: HINT_ID, reason: 'dismissed' },
  'questionnaire.response': {
    questionnaireId: QUESTIONNAIRE_ID,
    version: 1,
    when: 'post',
    answers: [
      { itemId: 'mental', value: 55 },
      { itemId: 'comment', text: 'Fun.' },
      { itemId: 'device', choices: ['laptop'] },
    ],
    durationMs: 41_000,
  },
  'group.formed': {
    groupCode: 'G001',
    formation: 'random',
    members: [
      { participantId: MEMBER_A, label: 'Violet' },
      { participantId: MEMBER_B, label: 'Amber' },
    ],
    waitedMs: 42_000,
  },
  'group.presence': { state: 'online' },
  'chat.message': { messageId: MESSAGE_ID, taskId: 'py-variables', text: 'Shall I try the loop?' },
  'script.trigger': {
    triggerId: SCRIPT_TRIGGER_ID,
    script: 'turn_taking',
    reason: 'One member typed 85% of the code in the last 5 min',
    outcome: 'delivered',
    taskId: 'py-variables',
    shares: [
      { participantId: MEMBER_A, share: 0.85 },
      { participantId: MEMBER_B, share: 0.15 },
    ],
  },
  'script.shown': {
    triggerId: SCRIPT_TRIGGER_ID,
    script: 'turn_taking',
    text: 'One of you has done most of the typing for a while. How about switching who types?',
    why: 'One member typed 85% of the code in the last 5 min',
  },
  'script.closed': { triggerId: SCRIPT_TRIGGER_ID, reason: 'acknowledged' },
  'llm.call': {
    callId: CALL_ID,
    hintId: HINT_ID,
    triggerId: TRIGGER_ID,
    attempt: 1,
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    modelVersion: 'gemini-3.5-flash-lite-001',
    promptVersion: 'hint-v1',
    promptSha256: '0'.repeat(64),
    temperature: 0.2,
    prompt: 'Task: Minutes in a day\n…',
    reply: 'What do you get if you multiply the hours by the minutes in an hour?',
    check: 'passed',
    latencyMs: 812,
    inputTokens: 420,
    outputTokens: 18,
  },
  'state.estimate': {
    estimateId: ESTIMATE_ID,
    taskId: 'py-variables',
    model: { id: 'course-v1', version: '2026-12-18', synthetic: true },
    state: 'struggling',
    probability: 0.78,
    features: { minutesOnTask: 4, failedRuns5m: 3 },
    latencyMs: 6,
  },
  'signal.face': {
    windowStartMono: 60_000,
    windowMs: 5_000,
    frames: 140,
    faceShare: 0.98,
    eyeOpenness: 0.29,
    blinks: 2,
    irisH: 0.51,
    irisV: 0.02,
    gazeSpread: 0.08,
    headYaw: -3.2,
    headPitch: 4.1,
    headRoll: 0.6,
    headMovement: 5.4,
    brightness: 0.46,
    fps: 28,
    inferenceMs: 9.5,
  },
  'signal.mouse': {
    windowStartMono: 60_000,
    windowMs: 5_000,
    travelPx: 830,
    speed: 410,
    clicks: 1,
    idleShare: 0.6,
    areas: { task: 0.2, editor: 0.7, output: 0 },
  },
};

export interface SampleIds {
  studyId: string;
  sessionId: string;
  participantId: string;
}

export function sampleIds(): SampleIds {
  return { studyId: newId(), sessionId: newId(), participantId: newId() };
}

/** A valid event of the given type, with fresh ids unless they are passed in. */
export function sampleEvent<T extends EventType>(
  type: T,
  ids: SampleIds = sampleIds(),
  clientMono = 1_000,
): Extract<ClientEvent, { type: T }> {
  return {
    eventId: newId(),
    schemaVersion: SCHEMA_VERSION,
    ...ids,
    type,
    clientTs: '2026-12-11T10:00:00.000Z',
    clientMono,
    clockOffsetMs: 40.2,
    payload: SAMPLE_PAYLOADS[type],
  } as Extract<ClientEvent, { type: T }>;
}
