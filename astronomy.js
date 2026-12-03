// SPDX-License-Identifier: GPL-2.0-or-later

import {QUARTERS} from './quarter-times.js';

const PHASE_COUNT = 32;
const ORIGIN = 'https://svs.gsfc.nasa.gov';

// Jan 6, 2000, 18:14 UTC new moon, used only beyond the bundled ephemeris.
const MEAN_NEW_MOON = 947182440000;
const MEAN_LUNATION = 29.530588853 * 86400000;

export function phaseIndex(time) {
    const minute = time.getTime() / 60000;
    let low = 0;
    let high = QUARTERS.length - 1;
    if (minute < QUARTERS[low] || minute >= QUARTERS[high]) {
        const cycles = (time.getTime() - MEAN_NEW_MOON) / MEAN_LUNATION;
        return Math.round((cycles - Math.floor(cycles)) * PHASE_COUNT) % PHASE_COUNT;
    }
    while (high - low > 1) {
        const center = (high + low) >> 1;
        if (minute >= QUARTERS[center])
            low = center;
        else
            high = center;
    }
    const progress = (minute - QUARTERS[low]) / (QUARTERS[high] - QUARTERS[low]);
    return Math.round((low % 4 + progress) * PHASE_COUNT / 4) % PHASE_COUNT;
}

export function utcHour(time) {
    return time.toISOString().slice(0, 13) + ':00';
}

export function nasaFrames(payload, stamp) {
    let directory, number;
    if (payload.time !== stamp) {
        if (!stamp.startsWith('2027-') || payload.time !== '2026-12-31T23:00')
            throw new Error('NASA returned a frame for a different hour');
        const index = (Date.parse(stamp + 'Z') - Date.UTC(2027, 0, 1)) / 3600000 + 1;
        directory = '/vis/a000000/a005600/a005691/frames';
        number = String(index).padStart(4, '0');
    } else {
        const pattern = /^https?:\/\/svs\.gsfc\.nasa\.gov(\/vis\/a\d+\/a\d+\/a\d+\/frames)\/730x730_1x1_30p\/moon\.(\d{4,5})\.jpg$/;
        const match = pattern.exec(payload.image.url);
        if (!match)
            throw new Error('Unexpected image URL in NASA response');
        [, directory, number] = match;
    }
    const tiff = directory.endsWith('/a005691/frames') ? number.padStart(5, '0') : number;
    return {
        full: ORIGIN + directory + '/5760x3240_16x9_30p/plain/moon.' + tiff + '.tif',
        preview: ORIGIN + directory + '/730x730_1x1_30p/moon.' + number + '.jpg',
    };
}
