import type { Dictionary } from './en';

/**
 * Every word of the app's own that participants see, in Finnish: the same keys as `en.ts`. Built
 * on the study kit's Finnish wording. Have a native speaker read it, with your own texts, before
 * your ethics review does.
 */

const tasks = (n: number): string => (n === 1 ? '1 tehtävä' : `${String(n)} tehtävää`);

export const fi: Dictionary = {
  locale: 'fi-FI',

  common: {
    loading: 'Ladataan…',
    continue: 'Jatka',
    tryAgain: 'Yritä uudelleen',
    close: 'Sulje',
    cancel: 'Peruuta',
    ok: 'OK',
    send: 'Lähetä',
    sending: 'Lähetetään…',
    copy: 'Kopioi',
    copied: 'Kopioitu',
    copyFailed: 'Kopiointi epäonnistui',
    progress: 'Eteneminen',
    stepDone: ' (valmis)',
  },

  titles: {
    join: 'Liity tutkimukseen · Tunnelma',
    consent: 'Suostumus · Tunnelma',
    sessions: 'Istuntosi · Tunnelma',
    tasks: 'Tehtävät · Tunnelma',
    done: 'Kiitos · Tunnelma',
    withdrawn: 'Olet vetäytynyt · Tunnelma',
  },

  site: {
    mainNav: 'Päävalikko',
    researcherLogin: 'Tutkijan kirjautuminen',
    logIn: 'Kirjaudu',
    joinStudy: 'Liity tutkimukseen',
    join: 'Liity',
    footer:
      'Osallistujat eivät koskaan anna nimeään tai sähköpostiosoitettaan: he osallistuvat koodilla.',
  },

  steps: ['Tutkimuskoodi', 'Suostumus', 'Tehtävät', 'Valmis'],

  join: {
    studyTitle: 'Liity tutkimukseen',
    studyLead:
      'Kirjoita koodi, jonka sait opettajaltasi tai tutkimusryhmältä. Nimeäsi tai sähköpostiosoitettasi ei kysytä.',
    personalTitle: 'Jatka henkilökohtaisella koodillasi',
    personalLead: 'Kirjoita henkilökohtainen koodi, jonka sait liittyessäsi tai tutkimusryhmältä.',
    newHere: 'Uusi tutkimuksessa?',
    enterStudyCode: 'Kirjoita tutkimuskoodi',
    comingBack: 'Palaatko, tai saitko henkilökohtaisen koodin?',
    havePersonalCode: 'Minulla on henkilökohtainen koodi',
    studyCode: 'Tutkimuskoodi',
    studyCodeInvalid: 'Tutkimuskoodissa on kuusi kirjainta ja numeroa, esimerkiksi K7QM2X.',
    personalCode: 'Henkilökohtainen koodi',
    personalCodeInvalid:
      'Henkilökohtaisessa koodissa on kahdeksan kirjainta ja numeroa, esimerkiksi K7MP-4QXT.',
    personalEyebrow: 'Tutkimus · henkilökohtainen koodi',
  },

  consent: {
    loading: 'Ladataan tutkimusta…',
    personalTitle: 'Tässä tutkimuksessa käytetään henkilökohtaisia koodeja',
    personalText:
      'Jokainen osallistuja on saanut tutkimusryhmältä henkilökohtaisen koodin. Liity sillä.',
    enterPersonal: 'Kirjoita henkilökohtainen koodisi',
    unknownTitle: 'Tällä koodilla ei löydy tutkimusta',
    unknownText: (code) =>
      `Koodilla ${code} ei löydy avointa tutkimusta. Tarkista koodi opettajaltasi; tutkimus on voinut myös sulkeutua.`,
    problemTitle: 'Jokin meni vikaan',
    anotherCode: 'Kirjoita toinen koodi',
    eyebrow: (code) => `Tutkimus · koodi ${code}`,
    lead: 'Lue, mitä osallistuminen tarkoittaa, ennen kuin päätät.',
    updatedTitle: 'Suostumusteksti on päivittynyt',
    updatedText: 'Teksti muuttui lukiessasi. Lue se uudelleen ennen kuin liityt.',
    welcomeBackTitle: 'Tervetuloa takaisin',
    welcomeBackText: 'Olet jo liittynyt tähän tutkimukseen tällä selaimella.',
    continueWhereLeft: 'Jatka siitä, mihin jäit',
    textLabel: 'Suostumusteksti',
    version: (n) => `Suostumustekstin versio ${String(n)}`,
    saveCopy: 'Tallenna kopio',
    copyFile: (title, version, text) =>
      `# ${title}\n\nSuostumusteksti, versio ${String(version)}\n\n${text}\n`,
    inShort: 'Lyhyesti',
    decision: 'Päätöksesi',
    optional: '(valinnainen)',
    signal: {
      mouse:
        'Hyväksyn, että hiiren liikkeistäni lasketut piirteet tallennetaan (ei itse liikkeitä).',
      face: 'Hyväksyn, että web-kamerani kuvasta lasketut piirteet tallennetaan. Itse video ei koskaan poistu tältä tietokoneelta.',
    },
    agree: 'Olen lukenut yllä olevan tekstin ja suostun osallistumaan.',
    joining: 'Liitytään…',
    joinStudy: 'Liity tutkimukseen',
  },

  personalCode: {
    title: 'Henkilökohtainen koodisi',
    manySessions: (n) =>
      `Tutkimuksessa on ${String(n)} istuntoa. Tarvitset tämän koodin palataksesi seuraavaan.`,
    oneSession:
      'Tarvitset tämän koodin, jos palaat toisella selaimella tai haluat myöhemmin kysyä tiedoistasi.',
    copyCode: 'Kopioi koodi',
    saveFile: 'Tallenna tiedostoksi',
    file: (title, code) =>
      `${title}\n\nHenkilökohtainen koodisi: ${code}\n\nPalataksesi mene liittymissivulle, valitse "Minulla on henkilökohtainen koodi" ja kirjoita koodi.\n`,
    keepPrivate:
      'Kirjoita koodi muistiin tai tallenna se paikkaan, jota muut eivät näe. Se näytetään vain nyt, eikä tutkimusryhmä voi katsoa sitä puolestasi: koodista tallennetaan vain muoto, josta sitä ei voi palauttaa.',
    saved: 'Olen tallentanut koodini.',
  },

  disclosure: { recorded: 'Tallennetaan', never: 'Ei tallenneta koskaan' },

  progress: {
    state: {
      done: 'Tehty',
      active: 'Aloitettu',
      open: 'Avoinna nyt',
      waiting: 'Ei vielä avoinna',
      later: 'Edellisen istunnon jälkeen',
    },
    loading: 'Ladataan istuntojasi…',
    loadFailed: 'Istuntojasi ei voitu ladata',
    sessionOf: (index, count) => `Istunto ${String(index)}/${String(count)}`,
    yourSession: 'Istuntosi',
    allDone: 'Kaikki tehty, kiitos!',
    sessions: 'Istunnot',
    tasks,
    opens: (when) => `Avautuu ${when}`,
    closed: 'Tutkimus ei ole nyt avoinna, joten istuntoja ei voi aloittaa. Kysy tutkimusryhmältä.',
    waiting: (title, when) =>
      `${title} avautuu ${when ?? 'myöhemmin'}. Palaa silloin, ja ota henkilökohtainen koodisi mukaan, jos tämä selain on unohtanut sinut.`,
    active: 'Olet jo aloittanut tämän istunnon. Jatka siitä, mihin jäit.',
    open: (title, n) => `${title}: ${tasks(n)}. Ota aikaa; työsi tallentuu sitä mukaa kuin etenet.`,
    start: (started, index) =>
      index === null
        ? started
          ? 'Jatka istuntoa'
          : 'Aloita istunto'
        : started
          ? `Jatka istuntoa ${String(index)}`
          : `Aloita istunto ${String(index)}`,
    everySession: 'Olet tehnyt tämän tutkimuksen kaikki istunnot. Kiitos osallistumisestasi.',
    takePartAs: 'Osallistut koodilla',
    testParticipant: '(testiosallistuja)',
    personalCode: 'Henkilökohtainen koodi',
    copyPersonal: 'Kopioi henkilökohtainen koodisi',
    leaveComputer: 'Etkö ole sinä, tai onko tietokone yhteinen? Poistu tältä tietokoneelta',
    notJoinedTitle: 'Liity ensin tutkimukseen',
    notJoinedText:
      'Tämä selain ei ole liittynyt tähän tutkimukseen, tai se on unohtanut sinut edellisen istuntosi jälkeen. Palaa henkilökohtaisella koodillasi tai liity opettajaltasi saamallasi tutkimuskoodilla.',
  },

  ownTab: {
    title: 'Avaa tutkimus omaan välilehteensä',
    join: 'Tämä tutkimus voi tallentaa piirteitä kamerastasi tai hiirestäsi. Se toimii vain omassa välilehdessään, ei kurssisivun sisällä.',
    session:
      'Tämä istunto tallentaa piirteitä kamerastasi tai hiirestäsi. Se toimii vain omassa välilehdessään, ei kurssisivun sisällä. Jatka siellä henkilökohtaisella koodillasi.',
    open: 'Avaa uudessa välilehdessä',
  },

  withdraw: {
    button: 'Vetäydy tutkimuksesta',
    title: 'Vetäydytkö tutkimuksesta?',
    confirm: 'Vetäydy ja poista tietoni',
    busy: 'Vetäydytään…',
    stay: 'Jatka tutkimuksessa',
    deleted:
      'Kaikki sinusta tässä tutkimuksessa tallennettu, työsi ja vastauksesi, poistetaan 10 minuutin kuluessa, etkä voi enää osallistua. Tätä ei voi perua.',
    kept: 'Tutkimusryhmä säilyttää vain osallistujakoodisi ja vetäytymisesi ajankohdan, jotta se tietää sinun lopettaneen. Syytä ei tarvitse kertoa.',
    doneTitle: 'Olet vetäytynyt tutkimuksesta',
    doneText:
      'Kaikki sinusta tässä tutkimuksessa tallennettu poistetaan 10 minuutin kuluessa. Tutkimusryhmä säilyttää vain osallistujakoodisi ja vetäytymisesi ajankohdan.',
    doneThanks: 'Kiitos ajastasi. Voit sulkea tämän sivun.',
  },

  done: {
    thanks: 'Kiitos!',
    sessionDone: (done, count) =>
      `Istunto ${String(done)}/${String(count)} on valmis, ja työsi on tallennettu.`,
    finished: 'Istuntosi on valmis, ja työsi on tallennettu.',
    next: (title) => `Seuraavaksi: ${title}`,
    openNow: 'Avoinna nyt',
    comeBack:
      'Palataksesi valitse liittymissivulla ”Minulla on henkilökohtainen koodi” ja kirjoita:',
    continueNow: 'Jatka nyt',
    everySession: 'Olet tehnyt tämän tutkimuksen kaikki istunnot.',
    tookPartAs: 'Osallistuit koodilla',
    copyParticipant: 'Kopioi osallistujakoodisi',
    askLater: 'Jos haluat myöhemmin kysyä tiedoistasi, kerro tutkimusryhmälle tämä koodi.',
    closeTab: 'Voit nyt sulkea tämän välilehden.',
  },

  study: {
    notJoinedText:
      'Tämä selain ei ole liittynyt tähän tutkimukseen, tai se on unohtanut sinut edellisen istuntosi jälkeen.',
    preparingCamera: 'Valmistellaan kameran tarkistusta…',
    starting: 'Aloitetaan istuntoasi…',
    lockedTitle: 'Auki toisessa välilehdessä',
    lockedText:
      'Tämä istunto on jo auki toisessa välilehdessä tai ikkunassa. Jatka siellä, tai sulje se ja lataa tämä sivu uudelleen.',
    startFailed: 'Istuntoa ei voitu aloittaa',
    joinAgain: 'Liity uudelleen',
    yourSessions: 'Istuntosi',
    before: (index) => (index === null ? 'Ennen kuin aloitat' : `Ennen istuntoa ${String(index)}`),
    after: (index) => (index === null ? 'Istunnon jälkeen' : `Istunnon ${String(index)} jälkeen`),
    finishing: 'Lopetetaan',
    saving: 'Tallennetaan työtäsi…',
    notSent:
      'Osa työstäsi ei ole vielä päässyt palvelimelle. Tarkista internetyhteytesi ja yritä uudelleen. Pidä tämä välilehti auki siihen asti.',
  },

  workspace: {
    loadingEditor: 'Ladataan editoria…',
    upload: { ok: 'Tallennettu', retrying: 'Ei yhteyttä', stopped: 'Ei tallennu' },
    uploadText: {
      retrying: 'Ei yhteyttä: työsi säilyy tässä selaimessa ja lähetetään, kun yhteys palaa.',
      stopped: 'Palvelin ei enää ota vastaan tätä istuntoa.',
    },
    opened: (name, task) => `${name} avasi tehtävän ${String(task)}`,
    someone: 'Joku',
    noTasks: 'Tutkimuksessa ei ole vielä tehtäviä. Kysy tutkimusryhmältä.',
    kicker: (title, index, count) => `${title} · istunto ${String(index)}/${String(count)}`,
    kickerSolo: 'Tunnelma-tutkimus',
    tasks: 'Tehtävät',
    taskButton: (index, title, solved) =>
      `Tehtävä ${String(index)}: ${title}${solved ? ' (ratkaistu)' : ''}`,
    reconnecting: 'Yhdistetään uudelleen',
    participantCode: 'Osallistujakoodisi',
    takePartAs: 'Osallistut koodilla ',
    finish: 'Lopeta',
    groupDown:
      'Yhteys ryhmääsi on poikki; yritetään uudelleen. Voit jatkaa kirjoittamista: muutoksesi jaetaan, kun yhteys palaa.',
    taskOf: (index, count) => `Tehtävä ${String(index)}/${String(count)}`,
    solved: 'ratkaistu',
    previous: 'Edellinen tehtävä',
    next: 'Seuraava tehtävä',
    task: (index) => `Tehtävä ${String(index)}`,
    anotherTask: 'Toinen tehtävä',
    code: 'Koodi',
    run: 'Suorita',
    runNow: 'Suorita nyt',
    running: 'Suoritetaan…',
    or: 'tai',
    alsoRuns: 'suorittaa myös koodin',
    tabLeaves: 'saa sarkaimen siirtymään pois editorista',
    offline: 'Sinulla ei ole nyt yhteyttä ryhmääsi. Yritä uudelleen, kun yhteys palaa.',
    pythonFailedTitle: 'Python ei käynnistynyt tässä selaimessa',
    pythonFailed: (error) => `Kokeile ladata sivu uudelleen. (${error ?? 'tuntematon virhe'})`,
    finishTitle: (allSolved) => (allSolved ? 'Lopetetaanko istunto?' : 'Lopetetaanko silti?'),
    finishConfirm: 'Lopeta istunto',
    keepWorking: 'Jatka työskentelyä',
    solvedAll: (group) =>
      group ? 'Ryhmäsi ratkaisi kaikki tehtävät.' : 'Ratkaisit kaikki tehtävät.',
    solvedSome: (group, solved, count) =>
      `${group ? 'Ryhmäsi on ratkaissut' : 'Olet ratkaissut'} ${String(solved)}/${String(count)} tehtävää.`,
    noReturn: 'Et voi palata tehtäviin sen jälkeen.',
    othersCarryOn: 'Muut ryhmäsi jäsenet voivat jatkaa ilman sinua.',
    anotherMember: 'toinen jäsen',
    editor: 'Koodieditori',
    editorRole: 'editori',
    editorHelp: (keys) =>
      `Sarkain sisentää. Paina ${keys}, niin sarkain siirtää kohdistuksen pois editorista.`,
  },

  recorded: {
    button: 'Mitä tallennetaan',
    gotIt: 'Selvä',
    takePartAs: 'Osallistut koodilla',
    notLinked: 'Mitään tästä ei yhdistetä nimeesi.',
    stopAnyTime: 'Voit lopettaa milloin tahansa.',
  },

  run: {
    testResults: 'Testien tulokset',
    terminal: 'Pääte',
    runBy: (name) => `Suorittaja: ${name} · `,
    stopped: 'Pysäytetty',
    error: 'Virhe',
    noOutput: '(ei tulostetta)',
    outputCut: '… (tuloste katkaistu)',
    empty: 'Suorita koodisi, niin näet sen tulosteen ja testien tulokset.',
    timeoutNote: 'Suoritus pysäytettiin ennen kuin testit ehtivät käynnistyä. Katso pääte.',
    errorNote: 'Koodisi aiheutti virheen, joten testejä ei suoritettu. Katso pääte.',
    allPassed: (n) => (n === 1 ? 'Testi läpäisty' : `Kaikki ${String(n)} testiä läpäisty`),
    somePassed: (passed, n) => `Testit: ${String(passed)}/${String(n)} läpäisty`,
    passed: 'Läpäisty: ',
    failed: 'Epäonnistui: ',
    timedOut: (seconds) =>
      `Pysäytetty: ohjelma oli käynnissä yli ${seconds} sekuntia. Tarkista, ettei koodissa ole silmukkaa, joka ei pääty koskaan.`,
  },

  brief: {
    difficulty: { easy: 'helppo', medium: 'keskitaso', hard: 'vaikea' },
    exampleTests: 'Esimerkkitestit',
    exampleTestsText: 'Nämä suoritetaan koodisi kanssa joka kerta, piilotettujen testien lisäksi.',
  },

  ide: {
    startingPython: 'Käynnistetään Pythonia… ensimmäisellä kerralla tämä vie muutaman sekunnin',
    pythonFailed: 'Python ei käynnistynyt',
    running: 'Suoritetaan…',
    pythonReady: 'Python valmis',
    position: (line, column) => `Rivi ${String(line)}, sarake ${String(column)}`,
    spaces: 'Välilyönnit: 4',
    tabMovesFocus: 'Sarkain siirtää kohdistusta',
  },

  hint: {
    title: 'Vihje',
    close: 'Sulje vihje',
    why: 'Miksi näen tämän?',
    writtenByAi: 'Tekoälyn kirjoittama',
    helpfulGroup: 'Oliko vihjeestä apua?',
    wasHelpful: 'Oliko tästä apua?',
    helpful: 'Hyödyllinen',
    notHelpful: 'Ei hyödyllinen',
  },

  prompt: {
    title: {
      role_swap: 'Roolit',
      explain_before_run: 'Ennen suoritusta',
      turn_taking: 'Vuorotelkaa',
    },
    label: (title) => `Kehote: ${title}`,
    closeWithoutRunning: 'Sulje kehote suorittamatta',
    close: 'Sulje kehote',
  },

  checkin: {
    label: 'Pikakysely',
    close: 'Sulje vastaamatta',
    valence: {
      label: 'Epämiellyttävä … miellyttävä',
      low: 'Epämiellyttävä',
      high: 'Miellyttävä',
    },
    arousal: { label: 'Rauhallinen … kiihtynyt', low: 'Rauhallinen', high: 'Kiihtynyt' },
    whyNow: 'Miksi nyt:',
  },

  group: {
    connecting: 'Yhdistetään ryhmääsi…',
    loadingShared: 'Ladataan yhteistä koodia…',
    endedTitle: 'Tämä istunto on päättynyt',
    endedText: 'Palvelin päätti istunnon, esimerkiksi pitkän toimettomuuden jälkeen.',
    otherTabText:
      'Tämä istunto avattiin toisessa välilehdessä tai ikkunassa. Jatka siellä, tai sulje se ja lataa tämä sivu uudelleen.',
    withdrawnTitle: 'Olet vetäytynyt',
    withdrawnText: 'Olet vetäytynyt tästä tutkimuksesta, joten tämä istunto on suljettu.',
    refusedTitle: 'Ryhmääsi ei voitu liittyä',
    refusedText: (code) => `Palvelin ei hyväksynyt yhteyttä ryhmääsi (koodi ${String(code)}).`,
  },

  waiting: {
    title: 'Odotetaan ryhmääsi',
    startAlone: 'Aloita yksin',
    keepWaiting: 'Odota vielä',
    leave: 'Poistu',
    together: (others) =>
      `Teet tehtäviä yhdessä ${others === 1 ? 'toisen opiskelijan' : `${String(others)} muun opiskelijan`} kanssa. Ne alkavat heti, kun ryhmäsi on koolla.`,
    here: (n, size) => `${String(n)}/${String(size)} paikalla`,
    waitedFor: (time) => `Odotettu ${time}`,
    reconnecting: ' · yhdistetään uudelleen…',
    alone:
      'Kukaan muu ei ole vielä tullut. Voit odottaa vielä tai aloittaa tehtävät yksin: silloin työskentelet yksin koko istunnon ajan.',
  },

  members: {
    label: 'Ryhmäsi',
    you: 'Sinä',
    youAs: (name) => `Sinä (${name})`,
    driver: 'kuljettaja',
    state: { online: 'paikalla', offline: 'ei yhteyttä', finished: 'on lopettanut' },
  },

  chat: {
    title: 'Ryhmän chat',
    messages: 'Viestit',
    you: 'Sinä',
    formerMember: 'Entinen jäsen',
    notSentNow: 'Viestiä ei voitu lähettää.',
    notConnectedKept: 'Ei yhteyttä ryhmääsi. Viestisi pysyy tässä, kunnes lähetät sen.',
    notConnectedRetry: 'Ei yhteyttä ryhmääsi. Yritä hetken kuluttua uudelleen.',
    noMessages: 'Ei vielä viestejä.',
    sayHello: (names) => `Tervehdi muita (${names}) tai suunnitelkaa ensimmäinen askel.`,
    notSent: 'Ei lähetetty.',
    remove: 'Poista',
    newMessages: (n) => (n === 1 ? '1 uusi viesti' : `${String(n)} uutta viestiä`),
    messageLabel: 'Viesti ryhmällesi',
    placeholder: 'Kirjoita viesti ryhmällesi…',
    foot: 'Viestit tallennetaan tutkimukseen sellaisinaan: jätä niistä pois nimet ja yhteystiedot.',
  },

  questionnaire: {
    eyebrow: (context, index, count) => `${context} · ${String(index)}/${String(count)}`,
    requiredBefore: 'Tähdellä',
    requiredAfter: 'merkittyihin kysymyksiin on vastattava.',
    required: 'pakollinen',
    attention: (n) =>
      n === 1 ? 'Yksi kysymys vaatii huomiotasi.' : `${String(n)} kysymystä vaatii huomiotasi.`,
    chooseAll: 'Valitse kaikki sopivat.',
    retry: (problem) => `${problem} Vastauksesi ovat yhä tallessa; yritä uudelleen.`,
    problems: {
      unknown_item: 'Ei kuulu tähän kyselyyn.',
      answered_twice: 'Vastattu kahdesti.',
      required: 'Vastaa tähän.',
      not_on_scale: 'Valitse kohta asteikolta.',
      not_an_option: 'Valitse vaihtoehdoista.',
      too_long: (max) => `Käytä enintään ${String(max)} merkkiä.`,
    },
  },

  announce: {
    hint: (text) => `Uusi vihje: ${text}`,
    checkin: (prompt) => `Pikakysely: ${prompt}`,
    prompt: (title) => `Uusi kehote: ${title}`,
    tabMovesFocus: 'Sarkain siirtää nyt kohdistuksen pois editorista.',
    tabIndents: 'Sarkain sisentää nyt editorissa.',
  },

  camera: {
    title: 'Kameran tarkistus',
    turnOn: 'Käynnistä kamera',
    without: 'Jatka ilman kameraa',
    intro:
      'Hyväksyit tässä tutkimuksessa web-kameran piirteet. Työskennellessäsi tämä selain muuttaa kamerakuvan numeroiksi 5 sekunnin välein, esimerkiksi kuinka usein räpäytät silmiäsi ja mihin suuntaan pääsi osoittaa. Itse kuvaa ei koskaan tallenneta eikä lähetetä.',
    starting: 'Kamera käynnistyy. Ensimmäisellä kerralla kasvojen analyysin lataaminen vie hetken.',
    preview: 'Kamerakuvasi, joka näkyy vain sinulle',
    looking: 'Etsitään kasvojasi…',
    found: 'Kasvosi löytyivät. Voit jatkaa.',
    notFound: 'Kasvoja ei löytynyt. Istu kameraa kohti niin, että koko kasvosi näkyvät kuvassa.',
    dark: 'Kuva on tumma: lisää valoa kasvoillesi auttaa.',
    failedTitle: 'Kamera ei käynnistynyt',
    alsoWithout: 'Voit tehdä istunnon myös ilman kameraa.',
    advice: {
      'permission-denied':
        'Selain ei saanut lupaa käyttää kameraa. Salli kamera tälle sivustolle (osoiterivillä) ja yritä uudelleen.',
      'permission-denied-system':
        'Tietokoneesi asetukset eivät anna tämän selaimen käyttää kameraa. Salli se järjestelmän tietosuoja-asetuksista ja yritä uudelleen.',
      'not-found': 'Kameraa ei löytynyt.',
      'in-use':
        'Toinen sovellus käyttää kameraa, tai kamera ei näytä kuvaa. Sulje toinen sovellus ja yritä uudelleen.',
      'insecure-context': 'Kamera toimii vain, kun sivu on avattu https-yhteydellä.',
      unsupported:
        'Tämä selain ei pysty tekemään kasvojen analyysia. Uusi Chrome, Edge, Firefox tai Safari pystyy.',
    },
    otherProblem: (message) => `Kasvojen analyysi ei käynnistynyt (${message}).`,
  },

  errors: {
    network: 'Palvelimeen ei saatu yhteyttä. Tarkista yhteytesi.',
    http_error: 'Palvelin vastasi virheellä.',
    bad_response: 'Palvelin lähetti vastauksen, jota tämä sivu ei ymmärrä.',
    internal: 'Palvelimella meni jokin vikaan.',
    unknown_code: 'Tällä koodilla ei löydy osallistujaa. Tarkista koodi ja yritä uudelleen.',
    already_joined: 'Tällä koodilla on jo liitytty. Kirjaudu sillä.',
    withdrawn: 'Olet vetäytynyt tästä tutkimuksesta.',
    study_closed: 'Tutkimus ei ole nyt avoinna.',
    not_joined: 'Liity ensin tutkimukseen.',
    unknown_participant: 'Liity tutkimukseen uudelleen.',
    all_sessions_done: 'Olet tehnyt tämän tutkimuksen kaikki istunnot.',
    session_not_open: 'Seuraava istunto ei ole vielä avoinna.',
    no_tasks: 'Tässä istunnossa ei ole vielä tehtäviä. Kysy tutkimusryhmältä.',
    session_ended: 'Tämä istunto on päättynyt.',
    invalid_choices: 'Tutkimus ei tarjoa tätä valintaa.',
    too_many_attempts: 'Liian monta väärää koodia. Yritä myöhemmin uudelleen.',
    too_many_requests: 'Liian monta pyyntöä. Yritä hetken kuluttua uudelleen.',
    // The server's own messages are in English.
    other: () => 'Jokin meni vikaan. Yritä uudelleen.',
  },
};
