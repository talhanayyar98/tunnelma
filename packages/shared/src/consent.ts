import { generatedHintsDisclosure } from './disclosure';
import type { StudyLanguage } from './language';
import type { LlmProviderId } from './llm';

/**
 * A starting point for a study's consent text. Researchers replace it with the text their ethics
 * review approved; every saved change becomes a new consent version.
 */
export const DEFAULT_CONSENT_TEXT = `## About this study

You are invited to take part in a study about how students feel while they learn to program. You will solve short programming tasks in your browser and now and then answer a one-click question about how you feel.

## What is recorded

- Your code as you write it, and when you run it
- The output, errors and test results of your runs
- Your answers to the short check-ins
- When this tab is hidden, loses focus or goes offline

You take part under a code, such as P012. We never ask for your name, email or student number.

## Your rights

Taking part is voluntary. You can stop at any time without giving a reason, and it will not affect your grades. Contact the research team if you have questions or want your data removed.`;

/** The same starting point in Finnish, for studies whose participants see Finnish. */
const FINNISH_CONSENT_TEXT = `## Tietoa tutkimuksesta

Sinua pyydetään osallistumaan tutkimukseen, jossa selvitetään, miltä opiskelijoista tuntuu, kun he opettelevat ohjelmointia. Ratkaiset selaimessasi lyhyitä ohjelmointitehtäviä ja vastaat välillä yhdellä napsautuksella kysymykseen siitä, miltä sinusta tuntuu.

## Mitä tallennetaan

- Koodisi sitä mukaa kuin kirjoitat sitä, ja milloin suoritat sen
- Suoritustesi tulosteet, virheet ja testitulokset
- Vastauksesi lyhyisiin pikakyselyihin
- Milloin tämä välilehti on piilossa tai ei ole aktiivinen ja milloin yhteys katkeaa

Osallistut koodilla, kuten P012. Emme koskaan kysy nimeäsi, sähköpostiosoitettasi tai opiskelijanumeroasi.

## Oikeutesi

Osallistuminen on vapaaehtoista. Voit lopettaa milloin tahansa syytä kertomatta, eikä se vaikuta arvosanoihisi. Ota yhteyttä tutkimusryhmään, jos sinulla on kysyttävää tai haluat, että tietosi poistetaan.`;

/** The starting consent text in the language participants will see. */
export function defaultConsentText(language: StudyLanguage): string {
  return language === 'fi' ? FINNISH_CONSENT_TEXT : DEFAULT_CONSENT_TEXT;
}

/** A paragraph for the consent text of a study whose conditions include generated hints. */
export function generatedHintsConsent(
  provider: LlmProviderId,
  language: StudyLanguage = 'en',
): string {
  return language === 'fi'
    ? `## Tekoälyn kirjoittamat vihjeet

Osa osallistujista saa vihjeitä, jotka kirjoittaa tekoälypohjainen kielimalli. Jokainen tällainen vihje on merkitty tekstillä "Tekoälyn kirjoittama". ${generatedHintsDisclosure(provider, 'fi')}`
    : `## Hints written by AI

Some participants get hints written by an AI language model. Each such hint is marked "Written by AI". ${generatedHintsDisclosure(provider)}`;
}
