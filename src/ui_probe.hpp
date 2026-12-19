#pragma once

// Only injected into an in-memory session when invoked with --profile-ui.
// Timings are local and printed to stdout. No user profile is opened.
namespace orbit {
inline constexpr char uiProbe[] = R"probe(
    const state = () => window.orbitRequest({op:'state'});
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const assert = (ok, reason) => { if (!ok) throw new Error(reason); };
    const click = selector => {
        const button = document.querySelector(selector);
        assert(button && !button.disabled, 'Control unavailable: ' + selector);
        button.click();
    };
    const ready = await state();
    assert(ready.ok && !ready.persistent && !ready.playing && ready.game.tick === 0,
           'Requires a fresh in-memory session');
    // No animation loop is installed during this interval.
    await delay(3000);
    const paused = await state();
    assert(paused.game.tick === ready.game.tick, 'Clock moved during pause');
    click('.dispatch-btn');
    const started = await state();
    assert(started.playing && started.game.cars[0].order, 'Dispatch did not start');
    const start = await frame();
    const intervals = [];
    let last = start;
    while (last - start < 6000) {
        const next = await frame();
        intervals.push(next - last);
        last = next;
    }
    const beforePause = await state();
    assert(beforePause.playing && beforePause.game.tick >= 3, 'Simulation not advancing');
    click('.play');
    const stop = await state();
    assert(!stop.playing, 'Pause button failed');
    intervals.sort((a,b) => a-b);
    const ms = index => Math.round(intervals[index] * 100) / 100;
    return JSON.stringify({
        window: [innerWidth, innerHeight],
        devicePixelRatio,
        pauseMs: 3000,
        runningMs: Math.round(last - start),
        ticks: stop.game.tick,
        rafHz: Math.round(intervals.length * 10000 / (last - start)) / 10,
        medianMs: ms(Math.floor(intervals.length/2)),
        p95Ms: ms(Math.ceil(intervals.length*0.95)-1),
        maxMs: ms(intervals.length-1)
    });
)probe";
} // namespace orbit
