// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {phaseIndex, utcHour} from './astronomy.js';
import {fetchFrame, finishWith} from './nasa.js';

const LIGHT = 'picture-uri';
const DARK = 'picture-uri-dark';
const STYLE = 'picture-options';
const KEYS = [LIGHT, DARK, STYLE];
const PRIORITY = GLib.PRIORITY_DEFAULT;

function matches(error, code) {
    return error.matches(Gio.io_error_quark(), code);
}

async function makeDirectory(file, cancellable) {
    try {
        await finishWith(callback => file.make_directory_async(PRIORITY, cancellable, callback),
            (source, result) => source.make_directory_finish(result));
    } catch (error) {
        if (matches(error, Gio.IOErrorEnum.EXISTS))
            return;
        if (!matches(error, Gio.IOErrorEnum.NOT_FOUND))
            throw error;
        await makeDirectory(file.get_parent(), cancellable);
        await makeDirectory(file, cancellable);
    }
}

async function exists(file, cancellable) {
    try {
        await finishWith(callback => file.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, PRIORITY, cancellable, callback),
            (source, result) => source.query_info_finish(result));
        return true;
    } catch (error) {
        if (matches(error, Gio.IOErrorEnum.NOT_FOUND))
            return false;
        throw error;
    }
}

export default class LuaMoonExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._cache = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_cache_dir(), 'lua-moon-shell']));
        this._network = Gio.NetworkMonitor.get_default();
        this._settingsSignals = [
            this._settings.connect('changed::image-source', () => this._request()),
            this._settings.connect('changed::refresh-request', () => this._request()),
            this._settings.connect('changed::automatic', () => this._configureTimer()),
        ];
        this._networkSignal = this._network.connect('network-changed', (_monitor, available) => {
            if (available && !this._startupTimer && this._settings.get_boolean('automatic') && this._settings.get_string('image-source') === 'nasa')
                this._request();
        });
        this._configureTimer();
    }

    disable() {
        this._stopTimer();
        this._stopStartupTimer();
        if (this._cancellable)
            this._cancellable.cancel();
        this._network.disconnect(this._networkSignal);
        for (const id of this._settingsSignals)
            this._settings.disconnect(id);
        this._restore();
        this._networkSignal = null;
        this._settingsSignals = null;
        this._network = null;
        this._cancellable = null;
        this._cache = null;
        this._background = null;
        this._settings = null;
    }

    _stopTimer() {
        if (this._timer) {
            GLib.Source.remove(this._timer);
            this._timer = null;
        }
    }

    _stopStartupTimer() {
        if (this._startupTimer) {
            GLib.Source.remove(this._startupTimer);
            this._startupTimer = null;
        }
    }

    _configureTimer() {
        this._stopTimer();
        this._stopStartupTimer();
        if (!this._settings.get_boolean('automatic')) {
            if (this._cancellable)
                this._cancellable.cancel();
            this._settings.set_string('status', _('Automatic updates are paused.'));
            return;
        }
        this._scheduleNextCheck();
        this._startupTimer = GLib.timeout_add_seconds(PRIORITY, 20, () => {
            this._startupTimer = null;
            this._request();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scheduleNextCheck() {
        this._stopTimer();
        const interval = 600;
        const now = Math.floor(Date.now() / 1000);
        const delay = interval - (now - 15) % interval;
        this._timer = GLib.timeout_add_seconds(PRIORITY, delay, () => {
            this._timer = null;
            this._scheduleNextCheck();
            if (!this._startupTimer)
                this._request();
            return GLib.SOURCE_REMOVE;
        });
    }

    _request() {
        this._stopStartupTimer();
        if (this._cancellable)
            this._cancellable.cancel();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const settings = this._settings;
        const previous = this._pending;
        const pending = (async () => {
            if (previous)
                await previous;
            if (cancellable.is_cancelled())
                return;
            try {
                await this._refresh(settings, cancellable);
            } catch (error) {
                if (!cancellable.is_cancelled()) {
                    settings.set_string('status', _('Could not update the wallpaper. The current wallpaper was kept.'));
                    console.warn('[Lua Moon] ' + error.message);
                }
            }
        })();
        this._pending = pending;
        void pending.finally(() => {
            if (this._cancellable === cancellable)
                this._cancellable = null;
            if (this._pending === pending)
                this._pending = null;
        });
    }

    async _refresh(settings, cancellable) {
        const now = new Date();
        if (settings.get_string('image-source') === 'offline') {
            const index = String(phaseIndex(now)).padStart(2, '0');
            this._apply(this.dir.get_child('assets').get_child('phase-' + index + '.jpg').get_uri());
            settings.set_string('status', _('Offline phase wallpaper'));
            return;
        }
        const stamp = utcHour(now);
        const cache = this._cache;
        const slot = settings.get_int('cached-slot');
        if (slot >= 0 && settings.get_string('cached-hour') === stamp) {
            const cached = cache.get_child('nasa-4k-' + slot + '.jpg');
            if (await exists(cached, cancellable)) {
                if (!cancellable.is_cancelled()) {
                    this._apply(cached.get_uri());
                    settings.set_string('status', _('NASA image') + ' · ' + stamp.replace('T', ' ') + ' UTC');
                }
                return;
            }
        }

        settings.set_string('status', _('Checking NASA for an updated image…'));
        let image;
        try {
            image = await fetchFrame(this.dir.get_child('frame-worker.js').get_path(), stamp, cancellable);
        } catch (error) {
            if (!cancellable.is_cancelled())
                settings.set_string('status', _('NASA image unavailable. The current wallpaper was kept.'));
            return;
        }
        if (cancellable.is_cancelled())
            return;
        await makeDirectory(cache, cancellable);
        if (cancellable.is_cancelled())
            return;

        const active = [LIGHT, DARK].map(key => this._background.get_string(key));
        const nextSlot = [0, 1, 2].find(i => !active.includes(cache.get_child('nasa-4k-' + i + '.jpg').get_uri()));
        const file = cache.get_child('nasa-4k-' + nextSlot + '.jpg');
        await finishWith(
            callback => file.replace_contents_bytes_async(image, null, false, Gio.FileCreateFlags.PRIVATE, cancellable, callback),
            (source, result) => source.replace_contents_finish(result));
        if (cancellable.is_cancelled())
            return;
        this._apply(file.get_uri());
        settings.set_int('cached-slot', nextSlot);
        settings.set_string('cached-hour', stamp);
        settings.set_string('status', _('NASA image') + ' · ' + stamp.replace('T', ' ') + ' UTC');
    }

    _apply(uri) {
        const bg = this._background;
        if (KEYS.some(key => !bg.is_writable(key)))
            throw new Error('GNOME wallpaper settings are locked');
        const last = this._settings.get_string('last-wallpaper');
        const original = this._settings.get_value('original').deepUnpack();
        for (const key of [LIGHT, DARK]) {
            if (!last || bg.get_string(key) !== last)
                original[key] = bg.get_string(key);
        }
        const style = bg.get_string(STYLE);
        if (!last || style !== 'zoom')
            original[STYLE] = style;
        this._settings.set_value('original', new GLib.Variant('a{ss}', original));
        for (const key of [LIGHT, DARK]) {
            if (bg.get_string(key) !== uri)
                bg.set_string(key, uri);
        }
        if (style !== 'zoom')
            bg.set_string(STYLE, 'zoom');
        this._settings.set_string('last-wallpaper', uri);
    }

    _restore() {
        const last = this._settings.get_string('last-wallpaper');
        const original = this._settings.get_value('original').deepUnpack();
        const bg = this._background;
        const stillOurs = [LIGHT, DARK].filter(key => last && bg.get_string(key) === last);
        for (const key of stillOurs) {
            if (key in original && bg.is_writable(key))
                bg.set_string(key, original[key]);
        }
        if (stillOurs.length && STYLE in original && bg.is_writable(STYLE) && bg.get_string(STYLE) === 'zoom')
            bg.set_string(STYLE, original[STYLE]);
        this._settings.reset('last-wallpaper');
        this._settings.reset('original');
        this._settings.reset('status');
    }
}
