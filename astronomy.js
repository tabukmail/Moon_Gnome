// SPDX-License-Identifier: GPL-2.0-or-later

import {QUARTERS} from './quarter-times.js';

const PHASE_COUNT = 32;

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
