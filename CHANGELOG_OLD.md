# Older changes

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
