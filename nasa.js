// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const PRIORITY = GLib.PRIORITY_DEFAULT;
const MAX_JPEG = 6 * 1024 * 1024;

export function finishWith(start, finish) {
    return new Promise((resolve, reject) => {
        start((object, result) => {
            try {
                resolve(finish(object, result));
            } catch (error) {
                reject(error);
            }
        });
    });
}

export async function fetchFrame(workerPath, stamp, cancellable) {
    cancellable.set_error_if_cancelled();
    const gjs = GLib.find_program_in_path('gjs');
    if (!gjs)
        throw new Error('GJS is required for the NASA frame worker');

    // Keep codec loading and remote video seeks outside GNOME Shell.
    const worker = Gio.Subprocess.new([gjs, '-m', workerPath, stamp],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    let exited = false;
    const timeout = GLib.timeout_add_seconds(PRIORITY, 50, () => {
        worker.force_exit();
        return GLib.SOURCE_CONTINUE;
    });
    try {
        const [ok, output] = await finishWith(
            callback => worker.communicate_utf8_async(null, cancellable, callback),
            (source, result) => source.communicate_utf8_finish(result));
        exited = true;
        if (!ok || !worker.get_successful() || !output || output.length > MAX_JPEG * 4 / 3 + 8)
            throw new Error('Could not generate the NASA 4K still');
        const image = GLib.base64_decode(output.trim());
        if (image.length < 4 || image.length > MAX_JPEG ||
            image[0] !== 0xff || image[1] !== 0xd8 ||
            image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9)
            throw new Error('Invalid NASA wallpaper image');
        return new GLib.Bytes(image);
    } finally {
        GLib.Source.remove(timeout);
        if (!exited)
            worker.force_exit();
    }
}
