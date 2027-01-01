# Uncommon song machine

![A black rhythm wheel on pink, with 17/9 in the middle](docs/thumb.png)

This web page makes up complete songs in uncommon time signatures, polyrhythms, tunings, sounds, and effects. Some songs are strange in every way, and others in just one or two. They're meant to be different, and still good to listen to.

**[Play it in your browser](https://sfrey.github.io/uncommon-song-machine/)**. It works on phones and computers, with nothing to install and no account.

## Things to try

- Press **New song** until something surprises you.
- Ask for what you want: `17/9 with a fiddle`, `maqam with clarinet`, `calm bells in 5/4`, or `happy song in 10/8`.
- Change the song that's playing: `slower, with a flute`.
- Press **More like this** for a relative of the current song, or **Keep going** so it never ends.
- Open **Layers** to mute, balance, or swap any part while it plays.
- Open **Play** to join in, using notes from the song's own tuning.
- Press **Record** to capture your changes as you make them.

The wheel shows the rhythm. One turn is one bar, each ring is a layer, and dots turn red as they play. **How it works**, on the Ask tab, explains the rest.

## Getting a song back

Every song has a code, which you can copy on the **Songs** tab. For a plain random song, the code is just its three-word title. Enter it under **Ask** in either version to hear the same song.

A link can open a song too. Add `#song=` and the code to the page's address, with any `#` inside the code written as `%23`:

```
https://sfrey.github.io/uncommon-song-machine/#song=patient-velvet-orchard
```

A code is a recipe, not a recording. If a later update changes how songs are composed, an old code may play differently, so export any song you want to keep exactly as it is.

## Two versions

The same page runs here and [on Claude](https://claude.ai/artifact/YLuA5Pwk6LFgoXeGLAuDiR). What works depends on where you open it:

| | GitHub version | Claude version, as a visitor | Your own copy on Claude |
|---|---|---|---|
| Make, adjust, extend, and record songs | Yes | Yes | Yes |
| Ask in plain words | Built-in reader | Built-in reader | Built-in reader, plus Claude for looser requests |
| Export MP3, WAV, and MIDI | Yes | No | Yes (WAV and MIDI arrive in a zip) |
| Saved songs | Stay in this browser | Stay in this browser | Follow you between devices |
| Account | None | None | Claude account |

The built-in reader knows time signatures, tunings, scales, sounds, styles, and moods, and says which words it missed. Claude can also read requests such as "something for a haunted carousel, not too long". Those count toward your own Claude usage.

### Make your own copy in Claude

Claude can turn the files in this repository into a private page that belongs to you. You need a Claude account and a Claude that can read GitHub and publish artifacts, such as [Claude Code](https://claude.com/claude-code). Paste this:

> Get the files in the `docs` folder of https://github.com/sfrey/uncommon-song-machine and publish them, unchanged, as an artifact of mine called "Uncommon song machine", with `index.html` as the page. Leave out `.nojekyll`. Then declare these capabilities for it: `sample`, `downloads`, `db`, `user`, and `ui` with `claims` set to `all`.

## Exporting to music software

- **MP3** and **WAV** hold the sound.
- **MIDI** holds the notes, moved to the nearest ordinary piano keys. It opens almost everywhere.
- **MPE** is MIDI that keeps the song's exact tuning, and is offered when a song needs it. If it sounds out of tune, turn on MPE in your software and set the pitch bend range to 48.

## Privacy

The page has no tracking, no ads, and no server of its own. Songs are made and saved on your device. The page's lettering loads from Google Fonts, so your browser contacts Google for it.

## Running it yourself

There is nothing to build. Serve the `docs` folder and open the address it prints:

```
git clone https://github.com/sfrey/uncommon-song-machine
cd uncommon-song-machine/docs
python3 -m http.server
```

Opening `index.html` straight from disk won't work, because browsers don't let such pages start the sound engine.

| File | What it does |
|---|---|
| `compose.js` | Writes the song: form, meters, tunings, parts, and surprises |
| `synth.js` | Makes the sounds |
| `worker.js` | Renders audio in the background, and writes MP3 and WAV files |
| `midi.js` | Writes MIDI and MPE files |
| `ask.js`, `lore.js` | Read requests, and hold the named scales, tunings, and rhythms |
| `titles.js`, `code.js` | Song titles and codes |
| `app.js`, `index.html` | The page |
| `clarinet.js` | Recorded clarinet notes, packed small |
| `lame.min.js` | The MP3 encoder |

## Versions

This is version 1.0.0, the first public release. The version you are using is shown at the end of **How it works**. Changes are listed under [Releases](https://github.com/sfrey/uncommon-song-machine/releases).

## Problems and ideas

Please [open an issue](https://github.com/sfrey/uncommon-song-machine/issues). If a song sounds wrong, include its code and roughly when in the song it happens.

## Credits and license

Angine de Poitrine was an early inspiration. The page was built with [Claude](https://claude.com). The clarinet recordings and MP3 encoder come from other people, credited in [CREDITS.md](CREDITS.md).

Copyright © 2026 [sfrey](https://github.com/sfrey). Uncommon song machine is free software under the [GNU General Public License, version 3](LICENSE). You can use, change, and share it. If you share a changed version, you must share its code under the same license. It comes with no warranty.

The license covers the code, not the songs you make with it.
