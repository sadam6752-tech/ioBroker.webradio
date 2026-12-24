# Older changes

### 0.0.6 (2026-11-27)

- More robust: failures of background tasks are logged instead of becoming unhandled rejections, the daily
  station check keeps running after an error, the playback and volume states of a player count only when the
  player confirms them (ack), objects with custom settings are never deleted, also not by a migration

### 0.0.5 (2026-11-26)

- A favourite written straight into a player (by an agent, a script) is taken over and shows in webradio; any
  other URL shows in `external`; the other players of the same device are watched too; the help tells agents to use
  the messages

### 0.0.4 (2026-11-26)

- Set the wake-up radio without scripts: a form in the Device Manager card and an alarm panel in the vis widget

### 0.0.3 (2026-11-25)

- Cover of the playing song from the iTunes Search API (setting, on by default; artist and title go to Apple)
- Title history per player (`history` state and message)
- Daily check of the favourites; a station of radio-browser.info that does not answer gets its new URL from there
- Multiroom: one station on several players with one connection and one ffmpeg (`play` with `targets`)
- Wake-up radio per player (`alarm…` states and the message `alarm`); its volume and volume rise are settings
- A stop on the player itself is noticed (its playback state); a volume change by hand ends the fade-in
- Device Manager: a card per player with the radio switch, station, volume, sleep timer, previous / next (tab
  _Devices_ of the settings and of the admin)
- Import and export of the favourites (M3U, PLS, JSON, URL lists); the search without a name lists the most played
  stations of a country

### 0.0.2 (2026-11-25)

- Large station logos are scaled down to a PNG of 256 px instead of being left out
- Resume the last station, next and previous favourite: buttons, messages and the vis widget
- Sleep timer per player with a fade-out of the volume: state, message and the vis widget

### 0.0.1 (2026-11-25)

- First version: favourite stations with cached logos, search in radio-browser.info, players found automatically
  (ioBroker.assistant, satellite-display, Dune HD) or any media.url state
- Stream proxy with ffmpeg (FLAC/MP3 for ESPHome players) and ICY titles; playlists (m3u, pls, asx, xspf), HLS and
  redirects; the stream server takes the next free port when the configured one is in use
- vis widget "Radio" (vis 1): station tiles, player choice, stop, volume and now playing
- Help for AI agents (pi-agent): list, search, play, stop and now playing by message
