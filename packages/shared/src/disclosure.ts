import type { StudyLanguage } from './language';
import type { LlmProviderId } from './llm';
import { LLM_PROVIDER_NAMES } from './llm-api';

/** What a study records, as the consent screen and "What's being recorded" list it. */
export interface DisclosureText {
  recorded: readonly string[];
  notRecorded: readonly string[];
  /** Added in group sessions. */
  group: {
    recorded: readonly string[];
    notRecorded: readonly string[];
    /** What withdrawing deletes in group work (Phase 3 plan, decision 4). */
    withdrawal: string;
  };
}

/**
 * What Tunnelma records, in plain language, in each language participants can see. The consent
 * screen and the student's "What's being recorded" panel both use it, so they always say the
 * same thing.
 */
export const DISCLOSURE: Record<StudyLanguage, DisclosureText> = {
  en: {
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
    group: {
      recorded: [
        'In group work: which parts of the shared code you typed and the runs you start',
        'Your chat messages exactly as you write them, so please leave out names and contact details',
      ],
      notRecorded: [
        'Where your cursor is in the shared code: your group sees it, but it is not kept',
      ],
      withdrawal:
        'If you withdraw, your own edits, runs and messages are deleted, but the code your group wrote together stays, as it is also the other members’ work.',
    },
  },
  fi: {
    recorded: [
      'Koodisi sitä mukaa kuin kirjoitat sitä, ja milloin suoritat sen',
      'Suoritustesi tulosteet, virheet ja testitulokset',
      'Vastauksesi lyhyisiin pikakyselyihin',
      'Milloin tämä välilehti on piilossa tai ei ole aktiivinen ja milloin yhteys katkeaa',
      'Selaimesi tyyppi, ikkunan koko ja aikavyöhyke',
    ],
    notRecorded: [
      'Nimesi, sähköpostiosoitteesi tai opiskelijanumerosi',
      'Mitä teet tämän välilehden ulkopuolella',
      'Web-kameran, mikrofonin tai näytön tallenteet',
      'Yksittäisten näppäinpainallusten ajoitus',
    ],
    group: {
      recorded: [
        'Ryhmätyössä: mitkä yhteisen koodin osat kirjoitit ja mitkä suoritukset käynnistit',
        'Chat-viestisi täsmälleen sellaisina kuin kirjoitat ne, joten jätä niistä pois nimet ja yhteystiedot',
      ],
      notRecorded: [
        'Kohdistimesi paikka yhteisessä koodissa: ryhmäsi näkee sen, mutta sitä ei tallenneta',
      ],
      withdrawal:
        'Jos vetäydyt tutkimuksesta, omat muokkauksesi, suorituksesi ja viestisi poistetaan, mutta ryhmäsi yhdessä kirjoittama koodi säilyy, koska se on myös muiden jäsenten työtä.',
    },
  },
};

/** Who receives the request, in Finnish: the allative ("to whom") of each provider's name. */
const FINNISH_RECIPIENTS: Record<LlmProviderId, string> = {
  gemini: 'Googlelle (Gemini API)',
  openai_compatible:
    'kielimallipalvelimelle, jonka tutkijat ovat ottaneet käyttöön tätä tutkimusta varten',
  fake: 'tällä palvelimella toimivalle testimallille',
};

/** Added to the list where hints are written by a language model (BUILD_SPEC §6.4). */
export function generatedHintsDisclosure(
  provider: LlmProviderId,
  language: StudyLanguage = 'en',
): string {
  return language === 'fi'
    ? `Vihjeiden kirjoittamista varten tehtävä, koodisi ja viimeisin virheilmoituksesi lähetetään ${FINNISH_RECIPIENTS[provider]}. Mitään sinut tunnistavaa ei lähetetä.`
    : `To write hints, the task, your code and your last error are sent to ${LLM_PROVIDER_NAMES[provider]}. Nothing that identifies you is sent.`;
}
