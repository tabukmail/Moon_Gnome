// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk?version=4.0';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class LuaMoonPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: _('Lua Moon'), icon_name: 'weather-clear-night-symbolic'});
        window.add(page);

        const appearance = new Adw.PreferencesGroup({title: _('Wallpaper')});
        page.add(appearance);
        const modes = ['nasa', 'offline'];
        const sources = new Adw.ComboRow({
            title: _('Image source'),
            subtitle: _('NASA requires internet. Offline phases are approximate. Both views are north-up.'),
            model: Gtk.StringList.new([_('NASA hourly render'), _('Offline Moon phase')]),
            selected: modes.indexOf(settings.get_string('image-source')),
        });
        appearance.add(sources);
        const selectorSignal = sources.connect('notify::selected', () => {
            settings.set_string('image-source', modes[sources.selected]);
        });

        const automatic = new Adw.SwitchRow({
            title: _('Automatic updates'),
            subtitle: _('Refresh at sign-in and check every 10 minutes.'),
        });
        appearance.add(automatic);
        settings.bind('automatic', automatic, 'active', Gio.SettingsBindFlags.DEFAULT);

        const refresh = new Adw.ActionRow({title: _('Refresh wallpaper')});
        const refreshButton = new Gtk.Button({label: _('Refresh now'), valign: Gtk.Align.CENTER});
        refresh.add_suffix(refreshButton);
        refresh.activatable_widget = refreshButton;
        appearance.add(refresh);
        refreshButton.connect('clicked', () => {
            settings.set_uint('refresh-request', (settings.get_uint('refresh-request') + 1) >>> 0);
        });

        const status = new Adw.ActionRow({title: _('Status'), subtitle: _('Enable Lua Moon to start updating.')});
        appearance.add(status);
        const updateStatus = () => {
            status.subtitle = settings.get_string('status') || _('Enable Lua Moon to start updating.');
        };
        const statusSignal = settings.connect('changed::status', updateStatus);
        updateStatus();

        const details = new Adw.PreferencesGroup({title: _('About')});
        page.add(details);
        details.add(new Adw.ActionRow({
            title: _('Privacy'),
            subtitle: _('Online mode requests the UTC hour from NASA. No location access or tracking.'),
        }));
        const credit = new Adw.ActionRow({title: _('Moon imagery: NASA Scientific Visualization Studio')});
        const link = Gtk.LinkButton.new_with_label('https://svs.gsfc.nasa.gov/gallery/moonphase/', _('Source'));
        link.valign = Gtk.Align.CENTER;
        credit.add_suffix(link);
        details.add(credit);

        window.connect('close-request', () => {
            settings.disconnect(statusSignal);
            sources.disconnect(selectorSignal);
            return false;
        });
    }
}
