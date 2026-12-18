#!@GJS@ -m
// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import System from 'system';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

const MANIFEST_URL = 'https://science.nasa.gov/specials/apps/dial-a-moon/jsons/manifest.json';
const FRAME_ORIGIN = 'https://assets.science.nasa.gov/content/dam/science/cds/svs/';
const NASA_HOSTS = new Set(['science.nasa.gov', 'assets.science.nasa.gov']);
const WAIT = GLib.PRIORITY_DEFAULT;

function finishWith(start, finish) {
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
    if (uri.get_scheme() !== 'https' || !NASA_HOSTS.has(uri.get_host()) ||
        uri.get_userinfo() || (uri.get_port() !== -1 && uri.get_port() !== 443))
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

function newSession() {
    return new Soup.Session({timeout: 25, user_agent: 'LuaMoon-GNOME/1.0'});
}

function videoFrame(manifest, stamp) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(stamp))
        throw new Error('Invalid NASA frame time');
    const year = stamp.slice(0, 4);
    const timestamp = new Date(stamp + ':00Z');
    if (!Number.isFinite(timestamp.getTime()) || timestamp.toISOString().slice(0, 16) !== stamp)
        throw new Error('Invalid NASA frame time');
    const directory = manifest?.years?.[year]?.images?.north?.frameSetPath;
    const match = /^(a\d{6}\/a\d{6}\/a\d{6})\/frames\/730x730_1x1_30p\.jpg$/.exec(directory ?? '');
    if (!match)
        throw new Error('No supported north-up NASA series for ' + year);
    return {
        url: FRAME_ORIGIN + match[1] + '/phases_' + year + '_plain_2160p30.mp4',
        index: (timestamp.getTime() - Date.parse(year + '-01-01T00:00:00Z')) / 3600000,
    };
}

let manifestCache = null;
const MANIFEST_TTL = 6 * 3600 * 1000000;

async function getManifest(session, cancellable) {
    const now = GLib.get_monotonic_time();
    if (manifestCache && now - manifestCache.loadedAt < MANIFEST_TTL)
        return manifestCache.data;
    const bytes = await download(session, MANIFEST_URL, 256 * 1024, cancellable);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data?.years || typeof data.years !== 'object')
        throw new Error('Invalid NASA image manifest');
    manifestCache = {data, loadedAt: now};
    return data;
}

function waitForFrame(Gst, pipeline, sink, cancellable) {
    const bus = pipeline.get_bus();
    const deadline = GLib.get_monotonic_time() + 20 * 1000000;
    return new Promise((resolve, reject) => {
        GLib.timeout_add(WAIT, 25, () => {
            try {
                cancellable.set_error_if_cancelled();
                const error = bus.pop_filtered(Gst.MessageType.ERROR);
                if (error)
                    throw error.parse_error()[0];
                const sample = sink.try_pull_preroll(0);
                if (sample) {
                    resolve(sample);
                    return GLib.SOURCE_REMOVE;
                }
                if (GLib.get_monotonic_time() >= deadline)
                    throw new Error('Timed out waiting for NASA’s 4K frame');
                return GLib.SOURCE_CONTINUE;
            } catch (error) {
                reject(error);
                return GLib.SOURCE_REMOVE;
            }
        });
    });
}

async function fetchFrame(session, stamp, cancellable) {
    const manifest = await getManifest(session, cancellable);
    const {url, index} = videoFrame(manifest, stamp);
    const {default: Gst} = await import('gi://Gst?version=1.0');
    await import('gi://GstApp?version=1.0');
    cancellable.set_error_if_cancelled();
    Gst.init(null);

    // GStreamer seeks within the remote video rather than saving the full movie.
    const pipeline = Gst.parse_launch('souphttpsrc location=' + url +
        ' timeout=12 retries=0 automatic-redirect=false ! qtdemux ! decodebin caps=video/x-raw' +
        ' ! videoconvert ! video/x-raw,width=3840,height=2160,framerate=30/1' +
        ' ! jpegenc quality=94 ! appsink name=frame max-buffers=1');
    const sink = pipeline.get_by_name('frame');
    try {
        if (pipeline.set_state(Gst.State.PAUSED) === Gst.StateChangeReturn.FAILURE)
            throw new Error('Could not open NASA’s 4K video');
        let sample = await waitForFrame(Gst, pipeline, sink, cancellable);
        const [hasDuration, duration] = pipeline.query_duration(Gst.Format.TIME);
        const target = Math.floor(index * Gst.SECOND / 30);
        if (!hasDuration || target >= duration)
            throw new Error('Requested hour is not in NASA’s 4K video');
        if (index !== 0) {
            if (!pipeline.seek_simple(Gst.Format.TIME, Gst.SeekFlags.FLUSH | Gst.SeekFlags.ACCURATE, target))
                throw new Error('NASA’s 4K video did not accept a seek');
            sample = await waitForFrame(Gst, pipeline, sink, cancellable);
            if (Math.abs(sample.get_segment().time - target) > 1)
                throw new Error('NASA’s video returned a frame from another hour');
        }
        cancellable.set_error_if_cancelled();
        const buffer = sample.get_buffer();
        return new GLib.Bytes(buffer.extract_dup(0, buffer.get_size()));
    } finally {
        pipeline.set_state(Gst.State.NULL);
    }
}

try {
    const bytes = await fetchFrame(newSession(), ARGV[0], new Gio.Cancellable());
    if (bytes.get_size() > 6 * 1024 * 1024)
        throw new Error('NASA wallpaper exceeds the output limit');
    print(GLib.base64_encode(bytes.get_data()));
} catch (error) {
    printerr(error.message);
    System.exit(1);
}
