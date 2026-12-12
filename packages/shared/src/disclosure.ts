/**
 * What Tunnelma records, in plain language. The consent screen and the student's
 * "What's being recorded" panel both use this list, so they always say the same thing.
 */
export const CORE_DISCLOSURE = {
  recorded: [
    'Your code as you write it, and when you run it',
    'The output, errors and test results of your runs',
    'Your answers to the short check-ins',
    'When this tab is hidden, loses focus or goes offline',
    'Your browser type, window size and time zone',
  ],
  notRecorded: [
    'Your name, email or student number',
    'Anything outside this tab',
    'Webcam, microphone or screen recordings',
    'The timing of individual keystrokes',
  ],
} as const;

/** Added to the list in group sessions. */
export const GROUP_DISCLOSURE = {
  recorded: [
    'In group work: which parts of the shared code you typed, the runs you start and your chat messages',
  ],
  notRecorded: ['Where your cursor is in the shared code: your group sees it, but it is not kept'],
} as const;
