/* Uncommon: named scales, tunings and rhythms from many traditions. Data only.
   Traditions tune by ear and vary by region and player; these are common textbook approximations, in cents. */
const Lore = (() => {
  'use strict';
  /* id | name | cents | words that ask for it (regular expression) */
  const word = x => new RegExp('(?<![\\p{L}\\d])(?:' + x + ')(?![\\p{L}\\d])', 'u');
  const fam = (group, step, odd, rows) => rows.trim().split('\n').map(r => { const [id, name, cents, ...re] = r.trim().split('|').map(x => x.trim()); return { id, name, group, step, odd, cents: cents.split(' ').map(Number), re: word(re.length ? re.join('|') : name.toLowerCase()) }; });
  const SCALES = [
    ...fam('Maqam', 50, .66, `
      maqam-rast|Maqam Rast|0 200 350 500 700 900 1050|(?:maqam |makam )?rast
      maqam-bayati|Maqam Bayati|0 150 300 500 700 800 1000|bay+at+i|bayat
      maqam-hijaz|Maqam Hijaz|0 100 400 500 700 800 1000|hi[jcg]az
      maqam-saba|Maqam Saba|0 150 300 400 700 800 1000|saba
      maqam-sikah|Maqam Sikah|0 150 350 550 700 850 1050|sikah?
      maqam-huzam|Maqam Huzam|0 150 350 450 750 850 1050|huzam
      maqam-nahawand|Maqam Nahawand|0 200 300 500 700 800 1000|nah?awand
      maqam-kurd|Maqam Kurd|0 100 300 500 700 800 1000|kurd
      maqam-ajam|Maqam Ajam|0 200 400 500 700 900 1100|ajam
      maqam-nikriz|Maqam Nikriz|0 200 300 600 700 900 1000|nikriz`),
    ...fam('Turkish makam', 22.642, .6, `
      makam-ussak|Makam Uşşak|0 181 294 498 702 792 996|u[sş]+ak
      makam-huseyni|Makam Hüseyni|0 181 294 498 702 883 996|h[uü]seyni
      makam-rast|Makam Rast|0 204 385 498 702 906 1087|turkish rast`),
    ...fam('Persian dastgah', 50, .66, `
      dastgah-shur|Dastgah Shur|0 140 300 500 700 800 1000|shur
      dastgah-segah|Dastgah Segah|0 150 350 550 700 850 1050|segah
      dastgah-chahargah|Dastgah Chahargah|0 140 390 500 700 840 1090|chahargah
      dastgah-homayun|Dastgah Homayun|0 140 390 500 700 800 1000|homayoun|homayun
      dastgah-mahur|Dastgah Mahur|0 200 400 500 700 900 1100|mahu?r`),
    ...fam('Raga', 0, .5, `
      raga-bhairav|Raga Bhairav|0 112 386 498 702 814 1088|bhairav|mayamalavagowla
      raga-ahir|Raga Ahir Bhairav|0 112 386 498 702 884 1018|ahir(?: bhairav)?
      raga-yaman|Raga Yaman|0 204 386 590 702 884 1088|yaman|kalyani?
      raga-todi|Raga Todi|0 112 316 590 702 814 1088|todi
      raga-bhairavi|Raga Bhairavi|0 112 316 498 702 814 1018|bhairavi
      raga-kafi|Raga Kafi|0 204 316 498 702 884 1018|kafi
      raga-khamaj|Raga Khamaj|0 204 386 498 702 884 1018|khamaj
      raga-asavari|Raga Asavari|0 204 316 498 702 814 1018|asavari|darbari
      raga-bilawal|Raga Bilawal|0 204 386 498 702 884 1088|bilawal
      raga-marwa|Raga Marwa|0 112 386 590 884 1088|marwa
      raga-purvi|Raga Purvi|0 112 386 590 702 814 1088|purvi
      raga-malkauns|Raga Malkauns|0 316 498 814 1018|malkauns|hindolam
      raga-bhupali|Raga Bhupali|0 204 386 702 884|bhupali?|bhoop|mohanam
      raga-hamsadhwani|Raga Hamsadhwani|0 204 386 702 1088|hamsadhwani
      raga-durga|Raga Durga|0 204 498 702 884|durga
      raga-kirwani|Raga Kirwani|0 204 316 498 702 814 1088|kirwani
      raga-charukeshi|Raga Charukeshi|0 204 386 498 702 814 1018|charukeshi
      raga-shivaranjani|Raga Shivaranjani|0 204 316 702 884|shivaranjani`),
    ...fam('Japanese', 100, .35, `
      hirajoshi|Hirajoshi|0 200 300 700 800|hira.?joshi
      miyako|Miyako-bushi|0 100 500 700 800|miyako.?bushi|in.?sakura|sakura
      insen|Insen|0 100 500 700 1000|in ?sen
      iwato|Iwato|0 100 500 600 1000|iwato
      yo|Yo scale|0 200 500 700 900|yo scale|min.?yo
      ryukyu|Ryukyu|0 400 500 700 1100|ryukyu|okinawan?
      kumoi|Kumoi|0 200 300 700 900|kumoi
      ritsu|Gagaku ritsu|0 204 498 702 906|gagaku|ritsu`),
    ...fam('Ethiopian qenet', 100, .35, `
      tizita|Tizita|0 200 400 700 900|tizita|tezeta
      tizita-minor|Tizita minor|0 200 300 700 800|tizita minor|minor tizita
      bati|Bati|0 400 500 700 1100|bati
      ambassel|Ambassel|0 100 500 700 800|ambass?el
      anchihoye|Anchihoye|0 100 500 600 900|anchi.?hoye`),
    ...fam('Modes and scales', 100, .25, `
      ionian|Major|0 200 400 500 700 900 1100|ionian|major scale
      dorian|Dorian|0 200 300 500 700 900 1000|dorian
      phrygian|Phrygian|0 100 300 500 700 800 1000|phrygian(?! dom)
      lydian|Lydian|0 200 400 600 700 900 1100|lydian(?! dom)
      mixolydian|Mixolydian|0 200 400 500 700 900 1000|mixolydian
      aeolian|Natural minor|0 200 300 500 700 800 1000|aeolian|natural minor|minor scale
      locrian|Locrian|0 100 300 500 600 800 1000|locrian
      harmonic-minor|Harmonic minor|0 200 300 500 700 800 1100|harmonic minor
      melodic-minor|Melodic minor|0 200 300 500 700 900 1100|melodic minor|jazz minor
      harmonic-major|Harmonic major|0 200 400 500 700 800 1100|harmonic major
      phrygian-dominant|Phrygian dominant|0 100 400 500 700 800 1000|phrygian dom\\w*|freygish|flamenco|klezmer|spanish
      double-harmonic|Double harmonic|0 100 400 500 700 800 1100|double harmonic|byzantine
      hungarian-minor|Hungarian minor|0 200 300 600 700 800 1100|hungarian(?: minor)?|gypsy|roma scale
      ukrainian-dorian|Ukrainian dorian|0 200 300 600 700 900 1000|ukrainian(?: dorian)?|romanian minor|mi.?sheberakh
      lydian-dominant|Lydian dominant|0 200 400 600 700 900 1000|lydian dom\\w*|acoustic scale|overtone scale
      altered|Altered scale|0 100 300 400 600 800 1000|altered(?: scale)?|super.?locrian
      whole-tone|Whole tone|0 200 400 600 800 1000|whole.?tone
      octatonic|Octatonic|0 200 300 500 600 800 900 1100|octatonic|diminished(?: scale)?|messiaen(?:'s)? (?:mode )?2|half.?whole
      messiaen3|Messiaen mode 3|0 200 300 400 600 700 800 1000 1100|messiaen\\S* (?:mode )?3|messiaen
      hexatonic|Augmented hexatonic|0 300 400 700 800 1100|hexatonic|augmented(?: scale)?
      blues|Blues scale|0 300 500 600 700 1000|blues scale
      major-pentatonic|Major pentatonic|0 200 400 700 900|major pentatonic|pentatonic
      minor-pentatonic|Minor pentatonic|0 300 500 700 1000|minor pentatonic
      prometheus|Prometheus|0 200 400 600 900 1000|prometheus|scriabin|mystic
      enigmatic|Enigmatic|0 100 400 600 800 1000 1100|enigmatic
      neapolitan|Neapolitan minor|0 100 300 500 700 800 1100|neapolitan
      persian-scale|Persian scale|0 100 400 500 600 800 1100|persian scale
      bebop|Bebop dominant|0 200 400 500 700 900 1000 1100|bebop(?: scale)?
      chromatic|Chromatic|0 100 200 300 400 500 600 700 800 900 1000 1100|chromatic(?: scale)?|twelve.?tone|12.?tone|atonal|dodecaphonic|serial(?:ism)?`),
    ...fam('Historical temperaments', 0, .3, `
      pythagorean|Pythagorean|0 203.9 407.8 498 702 905.9 1109.8|pythagor\\w+
      pythagorean-minor|Pythagorean minor|0 203.9 294.1 498 702 792.2 996.1|pythagor\\w+ minor
      meantone|Quarter-comma meantone|0 193.2 386.3 503.4 696.6 889.7 1082.9|(?:quarter.?comma )?mean.?tone
      meantone-minor|Meantone minor|0 193.2 310.3 503.4 696.6 813.7 1006.8|mean.?tone minor
      werckmeister|Werckmeister III|0 192.2 390.2 498 696.1 888.3 1092.2|werckmeister(?: iii| 3)?|well.?temper\\w*
      kirnberger|Kirnberger III|0 193.2 386.3 498 696.6 889.7 1088.3|kirnberger(?: iii| 3)?
      vallotti|Vallotti|0 196.1 392.2 502 698 894.1 1090.2|vall?ott?i|young temperament`),
    ...fam('Modern and theoretical', 0, .85, `
      utonal|Partch utonality|0 231 498 649 814 996|utonal\\w*
      undertone|Undertone series|0 128 267 417 583 765 969|undertones?|sub.?harmonics?(?: series)?
      welltuned|After The Well-Tuned Piano|0 204 471 702 969 1173|well.?tuned piano
      enharmonic|Greek enharmonic|0 50 100 498 702 752 802|enharmonic(?: genus)?|ancient greek|greek
      chromatic-genus|Greek chromatic genus|0 100 200 498 702 802 902|chromatic genus`)
  ];
  SCALES.push(...[
    ['golden', '833 cent golden scale', 833.09, [0, 99.27, 235.77, 366.91, 466.18, 597.32, 733.82], '833(?: cents?)?|golden(?: ratio)?(?: scale)?', 'map'],
    ['alpha', 'Carlos alpha', 702, [0, 156, 390, 546], '(?:carlos )?alpha', 'harm'], ['beta', 'Carlos beta', 702, [0, 191.5, 383, 511], '(?:carlos )?beta', 'harm'], ['gamma', 'Carlos gamma', 702, [0, 210.6, 386, 526.5], '(?:carlos )?gamma', 'harm'],
    ['stretched', 'Stretched octaves', 1215, [0, 202.5, 405, 506, 709, 911, 1114], 'stretched(?: octaves?)?', 'map']
  ].map(([id, name, period, cents, re, partials]) => ({ id, name, group: 'Modern and theoretical', step: 0, odd: .95, period, cents, partials, re: word(re) })));
  /* asking for the tradition as a whole: the song moves between several of its scales */
  const FAMILIES = [
    { id: 'maqam', name: 'Maqam', step: 50, odd: .66, of: ['maqam-bayati', 'maqam-rast', 'maqam-hijaz', 'maqam-saba', 'maqam-nahawand', 'maqam-kurd'], re: /\b(maqam\w*|maqom|arab\w*( tuning| scale| music)?|oriental)\b/ }, { id: 'makam', name: 'Turkish makam', step: 22.642, odd: .6, of: ['makam-ussak', 'makam-huseyni', 'makam-rast', 'maqam-hijaz'], re: /\b(makam\w*|turkish|ottoman)\b/ },
    { id: 'dastgah', name: 'Persian dastgah', step: 50, odd: .66, of: ['dastgah-shur', 'dastgah-homayun', 'dastgah-chahargah', 'dastgah-segah'], re: /\b(dastgah\w*|persian|iranian|radif)\b/ }, { id: 'raga', name: 'Raga', step: 0, odd: .5, of: ['raga-yaman', 'raga-bhairav', 'raga-kafi', 'raga-todi', 'raga-khamaj'], re: /\b(ra+gas?|hindustani|carnatic|karnatic|indian)\b/ },
    { id: 'japanese', name: 'Japanese pentatonics', step: 100, odd: .35, of: ['miyako', 'hirajoshi', 'insen', 'yo', 'kumoi'], re: /\bjapanese\b/ }, { id: 'ethiopian', name: 'Ethiopian qenet', step: 100, odd: .35, of: ['tizita', 'bati', 'ambassel', 'anchihoye'], re: /\b(ethiopian?|ethio.?jazz|qenet|kignit|qignit|mulatu)\b/ }
  ];
  /* rhythms: id is the meter the composer plays */
  const RHYTHMS = `
    3+2+2/8|lesnoto|kalamatianos?|rupak(?: ta+l)?|dev?r.?i hindi|dawr hindi|nawakht|tishram triputa
    2+2+3/8|rachenitsa|r[aă]cheni[tț]?sa|mandilatos
    2+3/8|pai?dushko|khanda chapu|t[uü]rk aksa[kğ][iı]?
    2+2+2+3/8|aksak|daichovo|karsilamas?|aqsaq|zeibekiko|zeybek
    2+2+3+2+2/8|kopanitsa|gankino
    2+2+2+3+2+2/8|krivo sadovsko
    2+2+2+2+3+2+2/8|bu[ck]himish|bučimiš
    3+2+2+2+2+3+2+2/16|jove malaj
    3+2+2+3/8|sama'?i(?: thaqil)?|aksak semai|cur[cç]una|jurjina
    2+3+2+3/8|jhapta+l
    4+4+4+4/8|te+n ?ta+l|trita+l
    2+2+2+2+2+2/8|ekta+l
    5+2+3+4/8|dhamar
    4+2+2/8|adi(?: ta+la?)?|kaharwa
    3+3/8|dadra|jig|tarantella
    3+2+2/8|misra chapu
    3+3+3/8|slip jig
    3+3+2/8|tresillo|habanera|masmudi|maqsum|malfuf|reggaet[oó]n|dembow
    3+4+3+2+4/16|(?:clave )?rumba(?: clave)?
    3+3+4+2+4/16|son clave|clave
    3+3+4+3+3/16|bossa(?: nova)?
    2+2+1+2+2+2+1/8|bemb[eé]|african bell|agbekor|agbadza
    3+3+2+2+2/8|buler[ií]as?|sole[aá]|alegr[ií]as?|guajira
    2+2+3+3+2/8|si?guiri?ya
    3/4|waltz|minuet|mazurka|polonaise|sarabande|ländler
    2/4|march|polka|samba
    6/8|barcarolle|siciliana`.trim().split('\n').map(l => { const p = l.trim().split('|'); return { id: p[0], re: new RegExp('(?<![\\p{L}])(?:' + p.slice(1).join('|') + ')(?![\\p{L}])', 'u') }; });
  /* added later, so always at the end of both lists: song codes count positions */
  const J = (id, name, cents) => SCALES.push({ id: 'just-' + id, name: 'Just ' + name, group: 'Just intonation', step: 0, odd: .4, cents, re: new RegExp('\\bjust ' + name) });
  J('major', 'major', [0, 204, 386, 498, 702, 884, 1088]); J('minor', 'minor', [0, 204, 316, 498, 702, 814, 1018]); J('dorian', 'dorian', [0, 204, 316, 498, 702, 884, 1018]); J('mixolydian', 'mixolydian', [0, 204, 386, 498, 702, 884, 1018]); J('lydian', 'lydian', [0, 204, 386, 590, 702, 884, 1088]);
  J('phrygian', 'phrygian', [0, 112, 316, 498, 702, 814, 1018]); J('harmonic-minor', 'harmonic minor', [0, 204, 316, 498, 702, 814, 1088]); J('pentatonic', 'pentatonic', [0, 316, 498, 702, 1018]); J('blue', 'bluesy major', [0, 204, 386, 498, 702, 884, 969]);
  FAMILIES.push({ id: 'just', name: 'Just intonation', step: 0, odd: .4, of: ['just-dorian', 'just-lydian', 'just-phrygian', 'just-mixolydian', 'just-harmonic-minor', 'just-pentatonic', 'just-blue', 'just-major', 'just-minor'], re: /\b(just[ -]inton\w*|just tuning|pure (tuning|intervals|ratios))\b/ });
  return { SCALES, FAMILIES, RHYTHMS };
})();
if (typeof module !== 'undefined') module.exports = Lore;
