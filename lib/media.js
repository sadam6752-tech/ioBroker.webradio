'use strict';

/*
 * The shared media commands of the catalog of ioBroker.assistant (HELP.md, family "media"): media.getPlayers,
 * media.search, media.play and media.nowPlaying. They are aliases under their full names: the short names list_targets,
 * search_stations, play and now_playing keep their own answers for old scripts.
 *
 * Rules of the catalog: success = an object without `error`; failure = {error, reason, candidates?}; `device` is an id
 * or a name, case-insensitive, an exact name before a partial one, several → AMBIGUOUS; unknown parameters are ignored;
 * play answers when the player plays, or {ok: true, pending: true} after about 15 s.
 *
 * The handlers know nothing of the adapter: they get a small interface (MediaApi), so the tests can give them a fake.
 */

const { findByName } = require('./config');
const { splitTitle } = require('./cover');

/** How long media.play waits for the player to report that it plays */
const PLAY_WAIT_MS = 15_000;
const MAX_LIMIT = 50;

/**
 * @typedef {object} MediaPlayer
 * @property {string} id - Player id (targets.<id>)
 * @property {string} name - Name
 * @property {string} [room] - First room
 * @property {boolean} playing - A station of this adapter plays
 * @property {string} [station] - Name of the playing station
 * @property {string} [title] - Title sent by the station
 */

/**
 * @typedef {object} MediaStation
 * @property {string} id - Favourite id, '' for a catalog station or a URL
 * @property {string} name - Name
 * @property {string} url - Stream URL
 * @property {string} [uuid] - radio-browser.info uuid
 * @property {string} [logo] - Logo URL
 * @property {string[]} [tags] - Tags
 */

/**
 * @typedef {object} MediaApi
 * @property {() => Promise<MediaPlayer[]>} players - The players
 * @property {() => MediaStation[]} favourites - The favourite stations
 * @property {(q: {query: string, limit: number, offset: number}) => Promise<Array<Record<string, unknown>>>} searchCatalog
 *   - radio-browser.info, most played first
 * @property {(id: string, uri: string) => Promise<{station: MediaStation} | {error: string, choices?: string[], notFound?: boolean}>} play
 *   - Plays uri (favourite, uuid, URL, name) on the player
 * @property {(id: string) => Promise<{station: MediaStation} | {error: string, notFound?: boolean}>} resume
 *   - Plays the last station (or goes on playing)
 * @property {(id: string, ms: number) => Promise<boolean | null>} waitPlaying - true when the player reports that it
 *   plays, false after ms, null when the player has no playback state
 * @property {(id: string) => Promise<{image: string, volume: number | null}>} details - Cover and volume
 */

/**
 * @param {string} error - Text for a human
 * @param {string} reason - Code
 * @param {string[]} [candidates] - Names that would fit
 * @returns {{error: string, reason: string, candidates?: string[]}} Failure answer of the catalog
 */
function fail(error, reason, candidates) {
    return { error, reason, ...(candidates ? { candidates } : {}) };
}

/**
 * The player a message means: `device` (or `target`, the name of the old commands) as id or name.
 *
 * @param {MediaPlayer[]} players - Players
 * @param {Record<string, unknown>} msg - Message
 * @param {boolean} [preferPlaying] - Without a device: the one player that plays, when there are several
 * @returns {{player: MediaPlayer} | {error: string, reason: string, candidates?: string[]}} Player or failure
 */
function pickPlayer(players, msg, preferPlaying = false) {
    const names = players.map(p => p.name);
    if (!players.length) {
        return fail('no players are set up in webradio', 'NOT_FOUND', []);
    }
    const want = String(msg.device ?? msg.target ?? '').trim();
    if (!want) {
        if (players.length === 1) {
            return { player: players[0] };
        }
        const playing = players.filter(p => p.playing);
        if (preferPlaying && playing.length === 1) {
            return { player: playing[0] };
        }
        return fail('no device given; webradio has several players', 'AMBIGUOUS', names);
    }
    const hits = findByName(players, want);
    if (hits.length === 1) {
        return { player: hits[0] };
    }
    if (hits.length > 1) {
        return fail(
            `"${want}" fits several players`,
            'AMBIGUOUS',
            hits.map(p => p.name),
        );
    }
    return fail(`no player "${want}"`, 'NOT_FOUND', names);
}

/**
 * @param {MediaPlayer} p - Player
 * @returns {{id: string, name: string}} The player as the answers name it
 */
const deviceOf = p => ({ id: p.id, name: p.name });

/**
 * media.getPlayers {} → {players: [{id, name, room?, active, kinds, playing, station?}]}
 *
 * @param {MediaApi} api - Adapter
 * @returns {Promise<Record<string, unknown>>} Answer
 */
async function getPlayers(api) {
    const players = await api.players();
    return {
        players: players.map(p => ({
            id: p.id,
            name: p.name,
            ...(p.room ? { room: p.room } : {}),
            active: p.playing,
            kinds: ['audio'],
            playing: p.playing,
            ...(p.playing && p.station ? { station: p.station } : {}),
        })),
    };
}

/**
 * media.search {query?, type?, title?, artist?, limit?, offset?} → {items: [{type: 'radio', uri, name, image?, …}]}.
 * Favourites that fit come first (uri = their id), then radio-browser.info (uri = the station uuid). webradio has
 * only radio stations: a `type` without `radio` finds nothing.
 *
 * @param {MediaApi} api - Adapter
 * @param {Record<string, unknown>} msg - Message
 * @returns {Promise<Record<string, unknown>>} Answer
 */
async function search(api, msg) {
    const types = String(msg.type ?? '')
        .split(',')
        .map(t => t.trim().toLowerCase())
        .filter(Boolean);
    if (types.length && !types.includes('radio')) {
        return { items: [] };
    }
    const query = String(msg.query ?? msg.title ?? msg.artist ?? '').trim();
    if (!query) {
        return fail('query is missing: the name of a station', 'BAD_REQUEST');
    }
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.round(Number(msg.limit) || 10)));
    const offset = Math.max(0, Math.round(Number(msg.offset) || 0));
    const favourites = findByName(api.favourites(), query, s => s.tags || []);
    const favItems = favourites.map(s => ({
        type: 'radio',
        uri: s.id,
        name: s.name,
        ...(s.logo ? { image: s.logo } : {}),
        favourite: true,
    }));
    const seen = new Set(favourites.map(s => s.url));
    const fromCatalog = await api.searchCatalog({
        query,
        limit: Math.min(MAX_LIMIT, offset + limit),
        offset: 0,
    });
    const catItems = fromCatalog
        .filter(s => !seen.has(String(s.url)))
        .map(s => ({
            type: 'radio',
            uri: String(s.uuid),
            name: String(s.name),
            ...(s.favicon ? { image: String(s.favicon) } : {}),
            ...(s.country ? { country: String(s.country) } : {}),
            ...(s.codec ? { codec: String(s.codec) } : {}),
            ...(Number(s.bitrate) > 0 ? { bitrate: Number(s.bitrate) } : {}),
        }));
    return { items: [...favItems, ...catItems].slice(offset, offset + limit) };
}

/**
 * Turns a failure of the adapter ({error, ask?, choices?, notFound?}) into one of the catalog.
 *
 * @param {{error: string, ask?: string, choices?: string[], notFound?: boolean}} res - Failure
 * @returns {{error: string, reason: string, candidates?: string[]}} Answer
 */
function catalogFailure(res) {
    if (res.choices && res.choices.length > 1 && res.ask) {
        return fail(res.error, 'AMBIGUOUS', res.choices);
    }
    if (res.notFound) {
        return fail(res.error, 'NOT_FOUND', res.choices);
    }
    return fail(res.error, 'NOT_CONNECTED');
}

/**
 * media.play {uri?, device?} → {ok: true, device: {id, name}, station: {name, uri}, pending?}. Without uri: the last
 * station (resume). Answers when the player reports that it plays; a player without a playback state answers when the
 * stream is handed over; after 15 s {…, pending: true}.
 *
 * @param {MediaApi} api - Adapter
 * @param {Record<string, unknown>} msg - Message
 * @param {number} [waitMs] - How long to wait for the player
 * @returns {Promise<Record<string, unknown>>} Answer
 */
async function play(api, msg, waitMs = PLAY_WAIT_MS) {
    const sel = pickPlayer(await api.players(), msg);
    if ('error' in sel) {
        return sel;
    }
    const p = sel.player;
    const uri = String(msg.uri ?? msg.station ?? '').trim();
    const res = uri ? await api.play(p.id, uri) : await api.resume(p.id);
    if ('error' in res) {
        return catalogFailure(res);
    }
    const station = res.station;
    const plays = await api.waitPlaying(p.id, waitMs);
    return {
        ok: true,
        device: deviceOf(p),
        station: { name: station.name, uri: station.id || station.uuid || station.url },
        ...(plays === false ? { pending: true } : {}),
    };
}

/**
 * media.nowPlaying {device?} → {device: {id, name}, state, title?, artist?, station?, image?, volume?}. Without device:
 * the only player, or the only one that plays.
 *
 * @param {MediaApi} api - Adapter
 * @param {Record<string, unknown>} msg - Message
 * @returns {Promise<Record<string, unknown>>} Answer
 */
async function nowPlaying(api, msg) {
    const sel = pickPlayer(await api.players(), msg, true);
    if ('error' in sel) {
        return sel;
    }
    const p = sel.player;
    if (!p.playing) {
        return { device: deviceOf(p), state: 'stopped' };
    }
    const parts = splitTitle(p.title || '');
    const { image, volume } = await api.details(p.id);
    return {
        device: deviceOf(p),
        state: 'playing',
        ...(parts ? { title: parts.title, artist: parts.artist } : p.title ? { title: p.title } : {}),
        ...(p.station ? { station: p.station } : {}),
        ...(image ? { image } : {}),
        ...(typeof volume === 'number' ? { volume } : {}),
    };
}

/** The standard commands and their handlers; the keys are the command names the help answer lists */
const MEDIA_COMMANDS = {
    'media.getPlayers': api => getPlayers(api),
    'media.search': (api, msg) => search(api, msg),
    'media.play': (api, msg) => play(api, msg),
    'media.nowPlaying': (api, msg) => nowPlaying(api, msg),
};

module.exports = {
    MEDIA_COMMANDS,
    PLAY_WAIT_MS,
    fail,
    pickPlayer,
    getPlayers,
    search,
    play,
    nowPlaying,
    catalogFailure,
};
