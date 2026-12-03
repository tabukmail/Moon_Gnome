// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Soup from 'gi://Soup?version=3.0';

import {nasaFrames} from './astronomy.js';

const HOST = 'svs.gsfc.nasa.gov';
const WAIT = GLib.PRIORITY_DEFAULT;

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

async function download(session, url, limit, cancellable) {
    const uri = GLib.Uri.parse(url, GLib.UriFlags.NONE);
    if (uri.get_scheme() !== 'https' || uri.get_host() !== HOST || uri.get_userinfo())
        throw new Error('Unexpected NASA URL');
    const message = Soup.Message.new_from_uri('GET', uri);
    message.add_flags(Soup.MessageFlags.NO_REDIRECT);
    const stream = await finishWith(callback => session.send_async(message, WAIT, cancellable, callback),
        (source, result) => source.send_finish(result));
    try {
        if (message.get_status() !== Soup.Status.OK)
            throw new Error('NASA HTTP ' + message.get_status());
        const length = message.get_response_headers().get_content_length();
        if (length > limit)
            throw new Error('NASA frame exceeds download limit');
        const chunks = [];
        let size = 0;
        while (true) {
            const bytes = await finishWith(
                callback => stream.read_bytes_async(131072, WAIT, cancellable, callback),
                (source, result) => source.read_bytes_finish(result));
            if (bytes.get_size() === 0)
                break;
            size += bytes.get_size();
            if (size > limit)
                throw new Error('NASA frame exceeds download limit');
            chunks.push(bytes.get_data());
        }
        const data = new Uint8Array(size);
        let cursor = 0;
        for (const chunk of chunks) {
            data.set(chunk, cursor);
            cursor += chunk.length;
        }
        return data;
    } finally {
        await finishWith(callback => stream.close_async(WAIT, null, callback),
            (source, result) => source.close_finish(result));
    }
}

async function decode(data, width, height, cancellable) {
    const input = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(data));
    return finishWith(
        callback => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(input, width, height, true, cancellable, callback),
        (_object, result) => GdkPixbuf.Pixbuf.new_from_stream_finish(result));
}

export function newSession() {
    return new Soup.Session({timeout: 25, user_agent: 'LuaMoon-GNOME/1.0'});
}

export async function fetchFrame(session, stamp, cancellable) {
    const api = 'https://' + HOST + '/api/dialamoon/' + stamp;
    const payload = JSON.parse(new TextDecoder().decode(await download(session, api, 131072, cancellable)));
    const urls = nasaFrames(payload, stamp);
    let frame;
    try {
        frame = await decode(await download(session, urls.full, 30 * 1024 * 1024, cancellable), 3840, 2160, cancellable);
    } catch (error) {
        if (cancellable.is_cancelled())
            throw error;
        // A stock GNOME image loader may lack TIFF decoding. Keep the same NASA hour.
        frame = await decode(await download(session, urls.preview, 2 * 1024 * 1024, cancellable), 730, 730, cancellable);
    }

    const canvas = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 3840, 2160);
    canvas.fill(0x000000ff);
    const scale = frame.width === frame.height ? 1440 / frame.width : 1;
    const width = Math.round(frame.width * scale);
    const height = Math.round(frame.height * scale);
    const x = Math.floor((canvas.width - width) / 2);
    const y = Math.floor((canvas.height - height) / 2);
    frame.composite(canvas, x, y, width, height, x, y, scale, scale, GdkPixbuf.InterpType.BILINEAR, 255);

    const output = Gio.MemoryOutputStream.new_resizable();
    await finishWith(
        callback => canvas.save_to_streamv_async(output, 'jpeg', ['quality'], ['94'], cancellable, callback),
        (_object, result) => GdkPixbuf.Pixbuf.save_to_stream_finish(result));
    await finishWith(callback => output.close_async(WAIT, null, callback),
        (source, result) => source.close_finish(result));
    return output.steal_as_bytes();
}
