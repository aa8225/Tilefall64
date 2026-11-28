# Tilefall 64: legal, policy and IP checklist for Google Play

This is a practical checklist prepared while packaging the app, not legal
advice. It covers what could be checked from the code and public sources; items
marked **YOU** need a decision or action from AA Software Ltd. For anything
marked as a risk, a short consultation with a UK IP / games solicitor before a
wide launch is worth the cost.

## 1. Things you must do before publishing

- [x] Company number and registered office added to `privacy.html` and `licences.html`.
- [ ] **YOU: fill `[CONTACT EMAIL]`** in `privacy.html` and `store/listing.md`.
      UK company law (Companies Act 2006 and the Company, LLP and Business Names
      Regulations 2015) requires a company's website to show its registered name,
      number, place of registration and registered office.
- [ ] **YOU: check the privacy policy is live** at `https://tilefall.aasoftware.uk/privacy.html`
      after merging (GitHub Pages publishes it). Play needs a public, non-PDF URL.
- [ ] **YOU: check the AI-generated music** (see "Music" in section 3):
      the AI tool's terms allow commercial use, and no tune sounds like an
      existing song or game theme.
- [ ] **YOU: run a trade mark search for "Tilefall"** (see section 3) and decide
      whether to register it.
- [ ] **YOU: answer the trader question** in Play Console (EU Digital Services Act).
      A company publishing apps is normally a *trader*, so Play shows your
      address, phone and email to EU users. Use a business address and number.
- [ ] **YOU: keep the upload key safe** (password manager plus offline backup).

## 2. Licences of everything bundled (all allow commercial distribution)

| Component | Licence | Commercial use | What we did to comply |
|---|---|---|---|
| Game code, pixel art, music, sound | © AA Software Ltd (own work) | Yes | Copyright lines in files and on title screen |
| Press Start 2P font | SIL Open Font Licence 1.1 | Yes, bundled with software (it can't be sold on its own) | Licence shipped (`fonts/FONT-LICENSE.txt`), credited on Licences page; font not renamed or modified |
| QR Code Generator (Kazuhiko Arase) | MIT | Yes | Copyright and MIT notice on Licences page; "QR Code" trade mark of DENSO WAVE acknowledged |
| Capacitor core / android / share (Drifty Co.) | MIT | Yes | Notice on Licences page |
| AndroidX libraries (Google) | Apache 2.0 | Yes | Licence text shipped (`licences/APACHE-2.0.txt`) and credited |
| Apache Cordova Android framework | Apache 2.0 | Yes | As above, plus the Apache NOTICE line |

No GPL or other copyleft code is included, so the game's own code can stay
closed. The Licences page is reachable in the app from SHARE > LICENCES.
If you add libraries later, add them to `licences.html`.

## 3. Name, art, sound and gameplay review

**Name "Tilefall 64".** No existing app or game called exactly "Tilefall" turned
up in a web search. There are similarly named casual games: **"Tiles Fall"** (iOS,
Mudotek) and a few small itch.io projects called "Tile Fall". Different
spelling and styling makes confusion fairly unlikely but not impossible. A web
search is not a trade mark search: check the
[UK IPO](https://trademarks.ipo.gov.uk/ipo-tmtext), [EUIPO](https://euipo.europa.eu/eSearch/)
and [USPTO](https://tmsearch.uspto.gov/) registers in classes 9 and 41 (games
and software). Registering "Tilefall" in the UK costs about £170 online and
protects the name. "64" on its own is a number; just never use Nintendo 64 or
Commodore 64 logos, fonts or names in the game or its marketing.

**Gameplay.** Tilefall belongs to the classic catch-and-match arcade genre.
Game rules and mechanics as such are not protected by copyright in the UK or
US (e.g. *Nova v Mazooma*, UK 2007), and many games share these ideas. What
*is* protected is the specific expression: graphics, sounds, music, text, level
layouts, names and overall look. Tilefall's art, scenes, music, text and name
are its own. US courts have found infringement where a clone copied another
game's overall look very closely (*Tetris Holding v Xio*, 2012), so:
- don't name or compare with other games in the listing, screenshots, ads or game,
- keep future art, sounds, fonts and on-screen messages Tilefall's own,
- if a rights holder ever complains, Play usually forwards the complaint; take
  advice then.

**Art.** All in-game graphics are drawn in code by `game.js`; the icon, logo and
share images are original pixel art in the game's own style. No third-party
characters, logos or brands appear. The "BEDROOM 1985" scene shows a generic,
unbranded home computer.

**Sound.** All sound effects and music are synthesised live in code; there are
no sample or recorded audio files.

**Music (AI-generated).** The melodies are note lists in `game.js` that were
generated with an AI tool, then played by the game's own synthesiser.
- *Tool terms:* check the terms of the tool used allow commercial use and give
  you rights in the output (most paid AI tools do; some free tiers don't).
- *Ownership is uncertain:* UK law (CDPA 1988 s.9(3)) treats a computer-generated
  work as owned by the person who made the arrangements for it, but how this
  applies to modern AI is untested and under government review. In the US, purely
  AI-generated material is not protected by copyright. So others may be free to
  reuse the tunes; that doesn't stop you using them.
- *Resemblance:* AI can reproduce well-known melodies. Listen through every
  tune (title, game, bonus) and if any sounds like an existing song or game
  theme, change the notes. Reworking the tunes yourself also strengthens your
  ownership.

**Text.** Scene "thoughts" are short original lines. "Pale blue dot" (in the
README) is a phrase associated with Carl Sagan; a short phrase like this is not
protected by copyright, and the game itself uses its own wording ("PALE DOT").

**Other AI-assisted work.** The same points apply to any code or art made
with AI tools: check the tool's terms, and expect weaker copyright protection
for parts with little human input.

## 4. Privacy and data protection (UK GDPR, EU GDPR, Children's Code)

The game collects **no personal data**. High scores, three-letter initials and
the music setting are saved only in the phone's own storage and never sent
anywhere. There are no ads, analytics, crash reporting, accounts or purchases.
So:

- No cookie / consent banner is needed (nothing non-essential is stored or accessed for tracking).
- No ICO data protection fee is needed for this game alone (check if the company processes personal data elsewhere, e.g. customer records: [ICO fee self-assessment](https://ico.org.uk/for-organisations/data-protection-fee/self-assessment/)).
- The UK **Age Appropriate Design Code** (Children's Code) applies to services
  likely to be used by children. With no data collection, no tracking, no
  nudges and no profiling, the game meets its main standards. Keep it that way,
  or review the Code before adding any analytics, ads or online features.
- If you ever add analytics, ads, online leaderboards or crash reporting, the
  privacy policy, Data safety form and possibly a consent screen must change
  **before** that update ships.

## 5. Security measures in the Android app

See [ANDROID.md](ANDROID.md#security-settings-in-the-app): HTTPS only, strict
Content Security Policy, no permissions beyond INTERNET (which has no prompt),
no debugging in release, keys kept out of git, signed by Play App Signing.

## Play Console answers

Use these in **Policy and programs > App content**.

**Privacy policy:** `https://tilefall.aasoftware.uk/privacy.html`

**Ads:** No, my app does not contain ads.

**App access:** All functionality is available without special access.

**Content rating (IARC questionnaire):** Category *Game*. Answer **No** to
violence, blood, fear/horror, sexuality, nudity, bad language, drugs, alcohol,
tobacco, gambling and simulated gambling, crude humour, discrimination. User
interaction: users **cannot** interact or exchange content, **no** location
sharing, **no** digital purchases, **no** unrestricted internet. Expected
result: PEGI 3 / ESRB Everyone. (The "Haunted Hill" scene is mild cartoon
spookiness; if the questionnaire asks about scary imagery, answer honestly, which
at most gives PEGI 7.)

**Target audience and content:** **YOU decide.** Two honest options:
- *13 and over* (simplest). Fine if you are not aiming the game at children.
- *Include under-13 age groups* if you want to market to children. The app
  then falls under Google Play's **Families policy**. It already meets the
  main rules (no ads, no data collection, no tracking IDs, no purchases), but
  the review is stricter, and you would likely need to add a parent gate (a
  simple adult check) in front of the SHARE panel's outbound links and the
  privacy links. Ask for that change before choosing this option.
Answer "Does your store listing unintentionally appeal to children?" honestly;
bright 8-bit art can count, so pick the option that matches who you market to.

**Data safety:**
- Does your app collect or share any of the required user data types? **No.**
  (Data kept only on the device and never sent off it is not "collected" under
  Google's definition.)
- Is all user data encrypted in transit? Not applicable: none is transmitted.
- Account creation: **My app does not allow users to create an account.**
- Data deletion URL: not needed (no accounts, no collected data).
- Independent security review: No.

**Government app:** No. **Financial features:** None. **Health:** None.
**News app:** No. **COVID-19:** No. **Advertising ID:** No (the permission is
removed in the manifest).

**Store settings:** Category Games > Arcade. Contact email required.
Countries: all, or start with the UK. Price: Free (a free app can never be
changed to paid later).
