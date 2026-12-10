'use strict';

// The answer to "help" (js-controller PR #3638): its shape, the declaration in io-package.json, and that it names
// exactly the commands main.js handles and every state the adapter creates for a player.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { HELP, COMMANDS, ADMIN_COMMANDS, helpAnswer } = require('../../lib/help');

const root = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const ioPackage = JSON.parse(fs.readFileSync(path.join(root, 'io-package.json'), 'utf8'));

/** Commands main.js answers, from `obj.command === '<name>'` */
const handled = [...new Set([...main.matchAll(/obj\.command === '([^']+)'/g)].map(m => m[1]))];

describe('help', () => {
    it('answers { help, commands: [{ command, write }] }', () => {
        const answer = helpAnswer();
        assert.equal(typeof answer.help, 'string');
        assert.ok(answer.help.trim().length > 200);
        assert.ok(answer.help.length < 20000, 'pi-agent cuts a help at 20000 characters');
        for (const c of answer.commands) {
            const keys = Object.keys(c).sort();
            assert.deepEqual(keys, c.standard ? ['command', 'standard', 'write'] : ['command', 'write']);
            assert.equal(typeof c.write, 'boolean');
            assert.match(c.command, /^[A-Za-z][A-Za-z0-9_.:-]{0,39}$/);
        }
        assert.deepEqual(
            answer.commands.find(c => c.command === 'help'),
            { command: 'help', write: false },
        );
    });

    it('marks the commands that play, step, time or stop as writing, the rest as reading', () => {
        const writing = COMMANDS.filter(c => c.write)
            .map(c => c.command)
            .sort();
        assert.deepEqual(writing, [
            'alarm',
            'import_stations',
            'join',
            'media.play',
            'next',
            'play',
            'prev',
            'resume',
            'sleep',
            'stop',
        ]);
    });

    it('gives a copy, so a caller cannot change the list', () => {
        helpAnswer().commands[0].write = true;
        assert.equal(COMMANDS[0].write, false);
    });

    it('is declared in io-package.json, with the message box on', () => {
        assert.equal(ioPackage.common.supportedMessages?.help, true);
        assert.equal(ioPackage.common.messagebox, true);
    });

    it('lists every command main.js handles except the admin ones, and no other', () => {
        const listed = COMMANDS.map(c => c.command).sort();
        const expected = handled.filter(c => !ADMIN_COMMANDS.includes(c)).sort();
        assert.deepEqual(listed, expected);
        for (const c of ADMIN_COMMANDS) {
            assert.ok(handled.includes(c), `${c} is still handled`);
            assert.ok(!HELP.includes(c), `${c} stays out of the help`);
        }
        for (const c of listed.filter(c => c !== 'help')) {
            assert.match(HELP, new RegExp(`- ${c} \\{`), `${c} is described with its message`);
        }
    });

    it('names every state the adapter creates for a player', () => {
        const block = main.match(/const states = \[([\s\S]*?)\n\s*\];/);
        assert.ok(block, 'state list of createObjects found');
        const keys = [...block[1].matchAll(/\['([a-zA-Z]+)',/g)].map(m => m[1]);
        assert.ok(keys.length >= 8);
        for (const key of keys) {
            assert.match(HELP, new RegExp(`\\b${key}\\b`), `${key} is described`);
        }
    });

    it('marks the shared media commands with standard, each handled by lib/media.js', () => {
        const { MEDIA_COMMANDS } = require('../../lib/media');
        const standard = COMMANDS.filter(c => c.standard);
        assert.deepEqual(standard.map(c => c.standard).sort(), [
            'media.getPlayers',
            'media.nowPlaying',
            'media.play',
            'media.search',
        ]);
        for (const c of standard) {
            assert.equal(c.command, c.standard, 'the short names are taken by the old commands: full names');
            assert.equal(typeof MEDIA_COMMANDS[c.command], 'function', `${c.command} has a handler`);
            assert.ok(handled.includes(c.command), `${c.command} is dispatched by onMessage`);
        }
        assert.deepEqual(Object.keys(MEDIA_COMMANDS).sort(), standard.map(c => c.command).sort());
        assert.match(main, /MEDIA_COMMANDS\[obj\.command\]\(this\.mediaApi\(\), msg\)/);
    });

    it('keeps the old commands, without a standard mark', () => {
        for (const name of ['list_targets', 'search_stations', 'play', 'now_playing']) {
            const c = COMMANDS.find(x => x.command === name);
            assert.ok(c, `${name} is still listed`);
            assert.equal(c.standard, undefined);
        }
    });

    it('holds no live values', () => {
        assert.doesNotMatch(HELP, /\d+\.\d+\.\d+\.\d+/, 'no IP address');
        assert.doesNotMatch(HELP, /webradio\.\d/, 'no fixed instance number');
    });
});
