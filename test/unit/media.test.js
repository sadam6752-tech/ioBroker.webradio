'use strict';

// The shared media commands of the catalog (HELP.md of ioBroker.assistant): answers in the shape of the catalog,
// failures as {error, reason, candidates?}, players matched by id or name.

const assert = require('node:assert/strict');
const { MEDIA_COMMANDS, PLAY_WAIT_MS, pickPlayer, getPlayers, search, play, nowPlaying } = require('../../lib/media');

/**
 * A fake adapter: two players, two favourites, a catalog with two stations.
 *
 * @param {Partial<import('../../lib/media').MediaApi>} [over] - Replaced parts
 * @returns {import('../../lib/media').MediaApi & {calls: string[]}} Fake
 */
function fakeApi(over = {}) {
    const calls = [];
    const players = [
        {
            id: 'kitchen',
            name: 'Kitchen',
            room: 'Küche',
            playing: true,
            station: 'SWR3',
            title: 'Queen - Bohemian Rhapsody',
        },
        { id: 'bath', name: 'Bath', room: '', playing: false, station: '', title: '' },
    ];
    const favourites = [
        { id: 'swr3', name: 'SWR3', url: 'http://swr3/stream', logo: '/logo/swr3', tags: ['pop'] },
        { id: 'record', name: 'Radio Record', url: 'http://record/stream', logo: '', tags: ['dance'] },
    ];
    return {
        calls,
        players: async () => players.map(p => ({ ...p })),
        favourites: () => favourites,
        searchCatalog: async q => {
            calls.push(`search ${q.query} ${q.limit}`);
            return [
                {
                    uuid: 'u-1',
                    name: 'Record Party',
                    url: 'http://party',
                    favicon: 'http://party/logo',
                    country: 'Russia',
                    codec: 'AAC',
                    bitrate: 96,
                },
                {
                    uuid: 'u-2',
                    name: 'Radio Record (catalog)',
                    url: 'http://record/stream',
                    favicon: '',
                    country: '',
                    codec: '',
                    bitrate: 0,
                },
            ];
        },
        play: async (id, uri) => {
            calls.push(`play ${id} ${uri}`);
            if (uri === 'nothing') {
                return { error: 'no station "nothing" in the favourites or in radio-browser.info', notFound: true };
            }
            if (uri === 'radio') {
                return {
                    error: '"radio" matches several favourites',
                    ask: 'Which station?',
                    choices: ['SWR3', 'Radio Record'],
                };
            }
            return { station: { id: '', name: 'Record Party', url: 'http://party', uuid: uri } };
        },
        resume: async id => {
            calls.push(`resume ${id}`);
            return { station: favourites[0] };
        },
        waitPlaying: async () => true,
        details: async () => ({ image: 'http://cover', volume: 40 }),
        ...over,
    };
}

const noError = answer => assert.ok(!('error' in answer), `no error key: ${JSON.stringify(answer)}`);

describe('media commands (catalog HELP.md)', () => {
    it('has a handler for each of the four commands', () => {
        assert.deepEqual(Object.keys(MEDIA_COMMANDS).sort(), [
            'media.getPlayers',
            'media.nowPlaying',
            'media.play',
            'media.search',
        ]);
    });

    describe('device', () => {
        const players = [
            { id: 'kitchen', name: 'Kitchen', playing: false },
            { id: 'kitchen_2', name: 'Kitchen Panel', playing: true },
            { id: 'bath', name: 'Bath', playing: false },
        ];

        it('takes an id or a name, without case, an exact name before a partial one', () => {
            assert.equal(/** @type {any} */ (pickPlayer(players, { device: 'KITCHEN' })).player.id, 'kitchen');
            assert.equal(/** @type {any} */ (pickPlayer(players, { device: 'bath' })).player.id, 'bath');
            assert.equal(/** @type {any} */ (pickPlayer(players, { device: 'kitchen_2' })).player.id, 'kitchen_2');
            assert.equal(/** @type {any} */ (pickPlayer(players, { target: 'Bath' })).player.id, 'bath', 'old name');
        });

        it('answers AMBIGUOUS and NOT_FOUND with candidates', () => {
            const two = [
                { id: 'a', name: 'Kitchen left', playing: false },
                { id: 'b', name: 'Kitchen right', playing: false },
            ];
            assert.deepEqual(pickPlayer(two, { device: 'kitchen' }), {
                error: '"kitchen" fits several players',
                reason: 'AMBIGUOUS',
                candidates: ['Kitchen left', 'Kitchen right'],
            });
            const none = pickPlayer(players, { device: 'garage' });
            assert.equal(/** @type {any} */ (none).reason, 'NOT_FOUND');
            assert.deepEqual(/** @type {any} */ (none).candidates, ['Kitchen', 'Kitchen Panel', 'Bath']);
        });

        it('without a device: the only player, else AMBIGUOUS (or the only one that plays, when asked to)', () => {
            assert.equal(/** @type {any} */ (pickPlayer([players[2]], {})).player.id, 'bath');
            assert.equal(/** @type {any} */ (pickPlayer(players, {})).reason, 'AMBIGUOUS');
            assert.equal(/** @type {any} */ (pickPlayer(players, {}, true)).player.id, 'kitchen_2');
            assert.equal(/** @type {any} */ (pickPlayer([], {})).reason, 'NOT_FOUND');
        });
    });

    it('media.getPlayers lists the players', async () => {
        const answer = await getPlayers(fakeApi());
        noError(answer);
        assert.deepEqual(answer, {
            players: [
                {
                    id: 'kitchen',
                    name: 'Kitchen',
                    room: 'Küche',
                    active: true,
                    kinds: ['audio'],
                    playing: true,
                    station: 'SWR3',
                },
                { id: 'bath', name: 'Bath', active: false, kinds: ['audio'], playing: false },
            ],
        });
    });

    describe('media.search', () => {
        it('gives favourites first, then catalog stations; uri goes to play', async () => {
            const api = fakeApi();
            const answer = /** @type {any} */ (await search(api, { query: 'record', limit: 5, unknown: 1 }));
            noError(answer);
            assert.deepEqual(answer.items[0], { type: 'radio', uri: 'record', name: 'Radio Record', favourite: true });
            assert.deepEqual(answer.items[1], {
                type: 'radio',
                uri: 'u-1',
                name: 'Record Party',
                image: 'http://party/logo',
                country: 'Russia',
                codec: 'AAC',
                bitrate: 96,
            });
            assert.equal(answer.items.length, 2, 'the catalog copy of a favourite (same URL) is left out');
            assert.deepEqual(api.calls, ['search record 5']);
        });

        it('pages with offset and limit', async () => {
            const answer = /** @type {any} */ (await search(fakeApi(), { query: 'record', limit: 1, offset: 1 }));
            assert.deepEqual(
                answer.items.map(i => i.uri),
                ['u-1'],
            );
        });

        it('finds nothing for a type without radio, takes radio among others', async () => {
            assert.deepEqual(await search(fakeApi(), { query: 'record', type: 'track' }), { items: [] });
            const answer = /** @type {any} */ (await search(fakeApi(), { query: 'record', type: 'track, radio' }));
            assert.ok(answer.items.length > 0);
        });

        it('wants a query', async () => {
            assert.deepEqual(await search(fakeApi(), {}), {
                error: 'query is missing: the name of a station',
                reason: 'BAD_REQUEST',
            });
        });
    });

    describe('media.play', () => {
        it('plays the uri on the device and answers when it plays', async () => {
            const api = fakeApi();
            const answer = await play(api, { uri: 'u-1', device: 'bath' });
            assert.deepEqual(answer, {
                ok: true,
                device: { id: 'bath', name: 'Bath' },
                station: { name: 'Record Party', uri: 'u-1' },
            });
            assert.deepEqual(api.calls, ['play bath u-1']);
        });

        it('resumes without uri', async () => {
            const api = fakeApi();
            const answer = /** @type {any} */ (await play(api, { device: 'Kitchen' }));
            noError(answer);
            assert.deepEqual(answer.station, { name: 'SWR3', uri: 'swr3' });
            assert.deepEqual(api.calls, ['resume kitchen']);
        });

        it('answers pending when the player did not report playing in time', async () => {
            const answer = await play(fakeApi({ waitPlaying: async () => false }), { uri: 'u-1', device: 'bath' });
            assert.equal(/** @type {any} */ (answer).pending, true);
            assert.equal(/** @type {any} */ (answer).ok, true);
            const noState = await play(fakeApi({ waitPlaying: async () => null }), { uri: 'u-1', device: 'bath' });
            assert.equal(/** @type {any} */ (noState).pending, undefined, 'no playback state: handed over');
        });

        it('waits at most about 15 s', async () => {
            let waited = 0;
            await play(fakeApi({ waitPlaying: async (_id, ms) => ((waited = ms), true) }), {
                uri: 'x',
                device: 'bath',
            });
            assert.equal(waited, PLAY_WAIT_MS);
            assert.equal(PLAY_WAIT_MS, 15_000);
        });

        it('maps failures to the reasons of the catalog', async () => {
            const api = fakeApi();
            assert.deepEqual(await play(api, { uri: 'nothing', device: 'bath' }), {
                error: 'no station "nothing" in the favourites or in radio-browser.info',
                reason: 'NOT_FOUND',
            });
            assert.deepEqual(await play(api, { uri: 'radio', device: 'bath' }), {
                error: '"radio" matches several favourites',
                reason: 'AMBIGUOUS',
                candidates: ['SWR3', 'Radio Record'],
            });
            const lost = await play(
                fakeApi({ play: async () => ({ error: 'the player Bath does not exist any more' }) }),
                {
                    uri: 'x',
                    device: 'bath',
                },
            );
            assert.equal(/** @type {any} */ (lost).reason, 'NOT_CONNECTED');
            const noDevice = /** @type {any} */ (await play(api, { uri: 'u-1' }));
            assert.equal(noDevice.reason, 'AMBIGUOUS');
            assert.deepEqual(noDevice.candidates, ['Kitchen', 'Bath']);
        });
    });

    describe('media.nowPlaying', () => {
        it('splits the ICY title into artist and title', async () => {
            assert.deepEqual(await nowPlaying(fakeApi(), { device: 'kitchen' }), {
                device: { id: 'kitchen', name: 'Kitchen' },
                state: 'playing',
                title: 'Bohemian Rhapsody',
                artist: 'Queen',
                station: 'SWR3',
                image: 'http://cover',
                volume: 40,
            });
        });

        it('says stopped for a silent player', async () => {
            assert.deepEqual(await nowPlaying(fakeApi(), { device: 'bath' }), {
                device: { id: 'bath', name: 'Bath' },
                state: 'stopped',
            });
        });

        it('without a device takes the only player that plays', async () => {
            const answer = /** @type {any} */ (await nowPlaying(fakeApi(), {}));
            assert.equal(answer.device.id, 'kitchen');
        });
    });
});
