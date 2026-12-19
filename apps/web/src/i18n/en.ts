/**
 * Every word of the app's own that participants see, in English. `fi.ts` has the same keys:
 * the type-check fails when a Finnish text is missing or extra. Texts researchers write (consent,
 * tasks, check-in answers, questionnaires) and the texts the server words for participants
 * (packages/shared) are not here. Researchers' pages stay in English and do not use this.
 */

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

export const en = {
  /** For `<html lang>` and `Intl`; undefined uses the browser's own format. */
  locale: undefined as string | undefined,

  common: {
    loading: 'Loading…',
    continue: 'Continue',
    tryAgain: 'Try again',
    close: 'Close',
    cancel: 'Cancel',
    ok: 'OK',
    send: 'Send',
    sending: 'Sending…',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    progress: 'Progress',
    stepDone: ' (done)',
  },

  /** Browser tab titles. */
  titles: {
    join: 'Join a study · Tunnelma',
    consent: 'Consent · Tunnelma',
    sessions: 'Your sessions · Tunnelma',
    tasks: 'Tasks · Tunnelma',
    done: 'Thank you · Tunnelma',
    withdrawn: 'You have withdrawn · Tunnelma',
  },

  site: {
    mainNav: 'Main',
    researcherLogin: 'Researcher login',
    logIn: 'Log in',
    joinStudy: 'Join a study',
    join: 'Join',
    footer: 'Participants never give a name or email: they take part under a code.',
  },

  /** The steps of taking part, in the stepper on the join, consent and thank-you pages. */
  steps: ['Study code', 'Consent', 'Tasks', 'Done'],

  join: {
    studyTitle: 'Join a study',
    studyLead:
      'Enter the code your teacher or the research team gave you. You will not be asked for your name or email.',
    personalTitle: 'Continue with your personal code',
    personalLead: 'Enter the personal code you got when you joined, or from the research team.',
    newHere: 'New to the study?',
    enterStudyCode: 'Enter a study code',
    comingBack: 'Coming back, or got a personal code?',
    havePersonalCode: 'I have a personal code',
    studyCode: 'Study code',
    studyCodeInvalid: 'A study code has six letters and digits, such as K7QM2X.',
    personalCode: 'Personal code',
    personalCodeInvalid: 'A personal code has eight letters and digits, such as K7MP-4QXT.',
    personalEyebrow: 'Study · personal code',
  },

  consent: {
    loading: 'Loading the study…',
    personalTitle: 'This study uses personal codes',
    personalText:
      'Everyone taking part got a personal code from the research team. Join with that.',
    enterPersonal: 'Enter your personal code',
    unknownTitle: 'No study with this code',
    unknownText: (code: string): string =>
      `No open study has the code ${code}. Check the code with your teacher; the study may also have closed.`,
    problemTitle: 'Something went wrong',
    anotherCode: 'Enter another code',
    eyebrow: (code: string): string => `Study · code ${code}`,
    lead: 'Please read what taking part involves before you decide.',
    updatedTitle: 'The consent text was updated',
    updatedText: 'It changed while you were reading. Please read it again before joining.',
    welcomeBackTitle: 'Welcome back',
    welcomeBackText: 'You have already joined this study in this browser.',
    continueWhereLeft: 'Continue where you left off',
    textLabel: 'Consent text',
    version: (n: number): string => `Consent text version ${String(n)}`,
    saveCopy: 'Save a copy',
    copyFile: (title: string, version: number, text: string): string =>
      `# ${title}\n\nConsent text, version ${String(version)}\n\n${text}\n`,
    inShort: 'In short',
    decision: 'Your decision',
    optional: '(optional)',
    signal: {
      mouse:
        'I agree that features of my mouse movements (not the movements themselves) are recorded.',
      face: 'I agree that features computed from my webcam image are recorded. The video itself never leaves this computer.',
    },
    agree: 'I have read the text above and agree to take part.',
    joining: 'Joining…',
    joinStudy: 'Join the study',
  },

  personalCode: {
    title: 'Your personal code',
    manySessions: (n: number): string =>
      `This study has ${String(n)} sessions. You need this code to come back for the next one.`,
    oneSession:
      'You need this code if you come back from another browser, or to ask about your data later.',
    copyCode: 'Copy code',
    saveFile: 'Save as a file',
    file: (title: string, code: string): string =>
      `${title}\n\nYour personal code: ${code}\n\nTo come back, go to the join page, choose "I have a personal code" and enter it.\n`,
    keepPrivate:
      'Write it down or save it somewhere private. It is shown only now, and the research team can’t look it up for you: only a scrambled form of it is stored.',
    saved: 'I have saved my code.',
  },

  disclosure: { recorded: 'Recorded', never: 'Never recorded' },

  progress: {
    state: {
      done: 'Done',
      active: 'Started',
      open: 'Open now',
      waiting: 'Not open yet',
      later: 'After the session before it',
    },
    loading: 'Loading your sessions…',
    loadFailed: 'Your sessions could not be loaded',
    sessionOf: (index: number, count: number): string =>
      `Session ${String(index)} of ${String(count)}`,
    yourSession: 'Your session',
    allDone: 'All done, thank you!',
    sessions: 'Sessions',
    tasks: (n: number): string => plural(n, 'task', 'tasks'),
    opens: (when: string): string => `Opens ${when}`,
    closed:
      'The study is not open at the moment, so sessions can’t start. Please ask the research team.',
    waiting: (title: string, when: string | null): string =>
      `${title} opens ${when ?? 'later'}. Come back then, with your personal code if this browser has forgotten you.`,
    active: 'You started this session already. Continue where you left off.',
    open: (title: string, tasks: number): string =>
      `${title}: ${plural(tasks, 'task', 'tasks')}. Take your time; your work is saved as you go.`,
    start: (started: boolean, index: number | null): string =>
      `${started ? 'Continue' : 'Start'} ${index === null ? 'the session' : `session ${String(index)}`}`,
    everySession: 'You have done every session of this study. Thank you for taking part.',
    takePartAs: 'You take part as',
    testParticipant: '(test participant)',
    personalCode: 'Personal code',
    copyPersonal: 'Copy your personal code',
    leaveComputer: 'Not you, or a shared computer? Leave this computer',
    notJoinedTitle: 'Join the study first',
    notJoinedText:
      'This browser has not joined this study, or has forgotten you after your last session. Come back with your personal code, or join with the study code from your teacher.',
  },

  ownTab: {
    title: 'Open this study in its own tab',
    join: 'This study can record features from your camera or mouse, which works only in a tab of its own, not inside the course page.',
    session:
      'This session records features from your camera or mouse, which works only in a tab of its own, not inside the course page. Continue there with your personal code.',
    open: 'Open in a new tab',
  },

  withdraw: {
    button: 'Withdraw from the study',
    title: 'Withdraw from the study?',
    confirm: 'Withdraw and delete my data',
    busy: 'Withdrawing…',
    stay: 'Stay in the study',
    deleted:
      'Everything recorded about you in this study, your work and your answers, will be deleted within 10 minutes, and you can’t take part again. This can’t be undone.',
    kept: 'The research team keeps only your participant code and the time you withdrew, so they know you left. You don’t need to give a reason.',
    doneTitle: 'You have withdrawn from the study',
    doneText:
      'Everything recorded about you in this study will be deleted within 10 minutes. The research team keeps only your participant code and the time you withdrew.',
    doneThanks: 'Thank you for your time. You can close this page.',
  },

  done: {
    thanks: 'Thank you!',
    sessionDone: (done: number, count: number): string =>
      `Session ${String(done)} of ${String(count)} is finished and your work has been saved.`,
    finished: 'Your session is finished and your work has been saved.',
    next: (title: string): string => `Next: ${title}`,
    openNow: 'Open now',
    comeBack: 'To come back, choose “I have a personal code” on the join page and enter:',
    continueNow: 'Continue now',
    everySession: 'You have done every session of this study.',
    tookPartAs: 'You took part as',
    copyParticipant: 'Copy your participant code',
    askLater: 'If you want to ask about your data later, give the research team this code.',
    closeTab: 'You can close this tab now.',
  },

  study: {
    notJoinedText:
      'This browser has not joined this study, or has forgotten you after your last session.',
    preparingCamera: 'Preparing the camera check…',
    starting: 'Starting your session…',
    lockedTitle: 'Open in another tab',
    lockedText:
      'This session is already open in another tab or window. Please continue there, or close it and reload this page.',
    startFailed: 'The session could not start',
    joinAgain: 'Join again',
    yourSessions: 'Your sessions',
    before: (index: number | null): string =>
      index === null ? 'Before you start' : `Before session ${String(index)}`,
    after: (index: number | null): string =>
      index === null ? 'After the session' : `After session ${String(index)}`,
    finishing: 'Finishing',
    saving: 'Saving your work…',
    notSent:
      'Some of your work has not reached the server yet. Check your internet connection and try again. Please keep this tab open until then.',
  },

  workspace: {
    loadingEditor: 'Loading the editor…',
    upload: { ok: 'Saved', retrying: 'Offline', stopped: 'Not saving' },
    uploadText: {
      retrying: 'Offline: your work is kept in this browser and sent when the connection is back.',
      stopped: 'The server no longer accepts this session.',
    },
    opened: (name: string, task: number): string => `${name} opened task ${String(task)}`,
    someone: 'Someone',
    noTasks: 'This study has no tasks yet. Please ask the research team.',
    kicker: (title: string, index: number, count: number): string =>
      `${title} · session ${String(index)} of ${String(count)}`,
    kickerSolo: 'Tunnelma study',
    tasks: 'Tasks',
    taskButton: (index: number, title: string, solved: boolean): string =>
      `Task ${String(index)}: ${title}${solved ? ' (solved)' : ''}`,
    reconnecting: 'Reconnecting',
    participantCode: 'Your participant code',
    takePartAs: 'You take part as ',
    finish: 'Finish',
    groupDown:
      'The connection to your group is down; trying again. You can keep typing: your changes are shared when it is back.',
    taskOf: (index: number, count: number): string => `Task ${String(index)} of ${String(count)}`,
    solved: 'solved',
    previous: 'Previous task',
    next: 'Next task',
    task: (index: number): string => `Task ${String(index)}`,
    anotherTask: 'Another task',
    code: 'Code',
    run: 'Run',
    runNow: 'Run now',
    running: 'Running…',
    or: 'or',
    alsoRuns: 'also runs the code',
    tabLeaves: 'lets Tab leave the editor',
    offline:
      'You are not connected to your group at the moment. Try again when the connection is back.',
    pythonFailedTitle: 'Python could not start in this browser',
    pythonFailed: (error: string | null): string =>
      `Try reloading the page. (${error ?? 'unknown error'})`,
    finishTitle: (allSolved: boolean): string =>
      allSolved ? 'Finish the session?' : 'Finish anyway?',
    finishConfirm: 'Finish the session',
    keepWorking: 'Keep working',
    solvedAll: (group: boolean): string =>
      group ? 'Your group solved every task.' : 'You solved every task.',
    solvedSome: (group: boolean, solved: number, count: number): string =>
      `${group ? 'Your group has' : 'You have'} solved ${String(solved)} of ${String(count)} tasks.`,
    noReturn: 'You can’t come back to the tasks afterwards.',
    othersCarryOn: 'The others in your group can carry on without you.',
    anotherMember: 'another member',
    editor: 'Code editor',
    /** What screen readers call the editor in place of its role. */
    editorRole: 'editor',
    editorHelp: (keys: string): string =>
      `Tab indents. Press ${keys} so that Tab moves the focus out of the editor.`,
  },

  recorded: {
    button: 'What’s being recorded',
    gotIt: 'Got it',
    takePartAs: 'You take part as',
    notLinked: 'Nothing here is linked to your name.',
    stopAnyTime: 'You can stop at any time.',
  },

  run: {
    testResults: 'Test results',
    terminal: 'Terminal',
    runBy: (name: string): string => `Run by ${name} · `,
    stopped: 'Stopped',
    error: 'Error',
    noOutput: '(no output)',
    outputCut: '… (output cut)',
    empty: 'Run your code to see its output and the test results.',
    timeoutNote: 'The run was stopped before the tests could run. See the terminal.',
    errorNote: 'Your code raised an error, so the tests did not run. See the terminal.',
    allPassed: (n: number): string => `All ${String(n)} tests passed`,
    somePassed: (passed: number, n: number): string =>
      `Tests: ${String(passed)} of ${String(n)} passed`,
    passed: 'Passed: ',
    failed: 'Failed: ',
    timedOut: (seconds: string): string =>
      `Stopped: the program ran for more than ${seconds} seconds. Check for a loop that never ends.`,
  },

  brief: {
    difficulty: { easy: 'easy', medium: 'medium', hard: 'hard' },
    exampleTests: 'Example tests',
    exampleTestsText: 'These run with your code each time, together with hidden tests.',
  },

  ide: {
    startingPython: 'Starting Python… the first time takes a few seconds',
    pythonFailed: 'Python could not start',
    running: 'Running…',
    pythonReady: 'Python ready',
    position: (line: number, column: number): string => `Ln ${String(line)}, Col ${String(column)}`,
    spaces: 'Spaces: 4',
    tabMovesFocus: 'Tab moves focus',
  },

  hint: {
    title: 'Hint',
    close: 'Close the hint',
    why: 'Why am I seeing this?',
    writtenByAi: 'Written by AI',
    helpfulGroup: 'Was this hint helpful?',
    wasHelpful: 'Was this helpful?',
    helpful: 'Helpful',
    notHelpful: 'Not helpful',
  },

  prompt: {
    title: { role_swap: 'Roles', explain_before_run: 'Before you run', turn_taking: 'Take turns' },
    label: (title: string): string => `Prompt: ${title}`,
    closeWithoutRunning: 'Close the prompt without running',
    close: 'Close the prompt',
  },

  checkin: {
    label: 'Check-in',
    close: 'Close without answering',
    valence: { label: 'Unpleasant … pleasant', low: 'Unpleasant', high: 'Pleasant' },
    arousal: { label: 'Calm … excited', low: 'Calm', high: 'Excited' },
    whyNow: 'Why now:',
  },

  group: {
    connecting: 'Connecting to your group…',
    loadingShared: 'Loading the shared code…',
    endedTitle: 'This session has ended',
    endedText: 'It was ended on the server, for example after a long time without activity.',
    otherTabText:
      'This session was opened in another tab or window. Please continue there, or close it and reload this page.',
    withdrawnTitle: 'You have withdrawn',
    withdrawnText: 'You have withdrawn from this study, so this session is closed.',
    refusedTitle: 'Could not join your group',
    refusedText: (code: number): string =>
      `The server did not accept the connection to your group (code ${String(code)}).`,
  },

  waiting: {
    title: 'Waiting for your group',
    startAlone: 'Start on my own',
    keepWaiting: 'Keep waiting',
    leave: 'Leave',
    together: (others: number): string =>
      `You will work together with ${others === 1 ? 'one other student' : `${String(others)} others`} on the tasks. They start as soon as your group is complete.`,
    here: (n: number, size: number): string => `${String(n)} of ${String(size)} here`,
    waitedFor: (time: string): string => `Waiting for ${time}`,
    reconnecting: ' · reconnecting…',
    alone:
      'No one else has come yet. You can keep waiting, or start the tasks on your own: you then work alone for the whole session.',
  },

  members: {
    label: 'Your group',
    you: 'You',
    youAs: (name: string): string => `You (${name})`,
    driver: 'driver',
    state: { online: 'online', offline: 'not connected', finished: 'has finished' },
  },

  chat: {
    title: 'Group chat',
    messages: 'Messages',
    you: 'You',
    formerMember: 'A former member',
    notSentNow: 'The message could not be sent.',
    notConnectedKept: 'Not connected to your group. Your message stays here until you send it.',
    notConnectedRetry: 'Not connected to your group. Try again in a moment.',
    noMessages: 'No messages yet.',
    sayHello: (names: string): string => `Say hello to ${names}, or plan your first step.`,
    notSent: 'Not sent.',
    remove: 'Remove',
    newMessages: (n: number): string => plural(n, 'new message', 'new messages'),
    messageLabel: 'Message to your group',
    placeholder: 'Message your group…',
    foot: 'Messages are kept for the study as written: please leave out names and contact details.',
  },

  questionnaire: {
    eyebrow: (context: string, index: number, count: number): string =>
      `${context} · ${String(index)} of ${String(count)}`,
    requiredBefore: 'Questions marked',
    requiredAfter: 'need an answer.',
    required: 'required',
    attention: (n: number): string =>
      n === 1
        ? 'One question needs your attention.'
        : `${String(n)} questions need your attention.`,
    chooseAll: 'Choose all that apply.',
    retry: (problem: string): string => `${problem} Your answers are still here; please try again.`,
    problems: {
      unknown_item: 'Not an item of this questionnaire.',
      answered_twice: 'Answered twice.',
      required: 'Please answer this.',
      not_on_scale: 'Choose a point on the scale.',
      not_an_option: 'Choose from the options.',
      too_long: (max: number): string => `Use at most ${String(max)} characters.`,
    },
  },

  /** Read out by screen readers in the task view, after what they are reading. */
  announce: {
    hint: (text: string): string => `New hint: ${text}`,
    checkin: (prompt: string): string => `Check-in: ${prompt}`,
    prompt: (title: string): string => `New prompt: ${title}`,
    tabMovesFocus: 'Tab now moves the focus out of the editor.',
    tabIndents: 'Tab now indents in the editor.',
  },

  camera: {
    title: 'Camera check',
    turnOn: 'Turn on the camera',
    without: 'Continue without the camera',
    intro:
      'You agreed to webcam features in this study. While you work, this browser turns the camera picture into numbers, such as how often you blink and which way your head points, every 5 seconds. The picture itself is never saved or sent.',
    starting: 'Starting the camera. The first time, the face analysis takes a moment to load.',
    preview: 'Your camera picture, shown only to you',
    looking: 'Looking for your face…',
    found: 'Your face is found. You can continue.',
    notFound: 'No face found. Sit facing the camera, with your whole face in the picture.',
    dark: 'The picture is dark: more light on your face helps.',
    failedTitle: 'The camera could not start',
    alsoWithout: 'You can also do the session without the camera.',
    advice: {
      'permission-denied':
        'The browser was not allowed to use the camera. Allow the camera for this site (in the address bar) and try again.',
      'permission-denied-system':
        "Your computer's settings do not let this browser use the camera. Allow it in the system's privacy settings and try again.",
      'not-found': 'No camera was found.',
      'in-use':
        'The camera is in use by another app, or shows no picture. Close the other app and try again.',
      'insecure-context': 'The camera works only when this page is opened over https.',
      unsupported:
        'This browser cannot run the face analysis. A current Chrome, Edge, Firefox or Safari can.',
    },
    otherProblem: (message: string): string => `The face analysis could not start (${message}).`,
  },

  /** API errors participants can meet, by code; others use `other`. */
  errors: {
    network: 'The server could not be reached. Check your connection.',
    http_error: 'The server answered with an error.',
    bad_response: 'The server sent an answer this page does not understand.',
    internal: 'Something went wrong on the server.',
    unknown_code: 'No participant has this code. Check it and try again.',
    already_joined: 'This code has joined already. Log in with it.',
    withdrawn: 'You have withdrawn from this study.',
    study_closed: 'This study is not open at the moment.',
    not_joined: 'Please join the study first.',
    unknown_participant: 'Please join the study again.',
    all_sessions_done: 'You have done every session of this study.',
    session_not_open: 'The next session is not open yet.',
    no_tasks: 'This session has no tasks yet. Please ask the research team.',
    session_ended: 'This session has ended.',
    invalid_choices: 'This study does not offer that choice.',
    too_many_attempts: 'Too many wrong codes. Try again later.',
    too_many_requests: 'Too many requests. Try again in a moment.',
    /** Any other error: in English, the server's own message. */
    other: (message: string | null): string => message ?? 'Something went wrong.',
  },
};

export type Dictionary = typeof en;
