import { game } from "./main.js";
import { loadPreferences, savePreferences } from "./storage.js";

const DEFAULT_VOLUME = 0.6;
const CROSSFADE_MS = 850;

let currentBgmSrc = null;
let bgmElement = null;
let ambientNodes = null;
let pendingBgmPlay = false;
let autoplayBlocked = false;
let audioContext = null;
let muted = false;
let volume = DEFAULT_VOLUME;
let gestureListenerRegistered = false;
let fadeAnimationId = null;
let fadingOutElements = new Set();
let stateListener = null;

function prefersReducedMotion() {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

function clampVolume(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return DEFAULT_VOLUME;
    return Math.min(1, Math.max(0, num));
}

function notifyAudioState() {
    game.audioMuted = muted;
    game.audioVolume = volume;
    game.audioAutoplayBlocked = autoplayBlocked;
    if (typeof stateListener === "function") {
        stateListener({ muted, volume, autoplayBlocked });
    }
}

export function setAudioStateListener(listener) {
    stateListener = typeof listener === "function" ? listener : null;
}

function getAudioContext() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioContext) {
        try {
            audioContext = new AudioCtx();
        } catch {
            return null;
        }
    }
    return audioContext;
}

function cancelActiveFade() {
    if (fadeAnimationId !== null) {
        cancelAnimationFrame(fadeAnimationId);
        fadeAnimationId = null;
    }
    for (const el of fadingOutElements) {
        try {
            el.pause();
            el.currentTime = 0;
        } catch {
            // Ignore cleanup errors.
        }
    }
    fadingOutElements.clear();
}

function stopAmbientNodes(immediate = false) {
    if (!ambientNodes) return;
    const nodes = ambientNodes;
    ambientNodes = null;

    const ctx = getAudioContext();
    if (!ctx || immediate) {
        for (const osc of nodes.oscillators) {
            try {
                osc.stop();
            } catch {
                // Ignore stop errors.
            }
        }
        return;
    }

    try {
        const now = ctx.currentTime;
        const fadeSec = CROSSFADE_MS / 1000;
        nodes.masterGain.gain.cancelScheduledValues(now);
        nodes.masterGain.gain.setValueAtTime(nodes.masterGain.gain.value, now);
        nodes.masterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        setTimeout(() => {
            for (const osc of nodes.oscillators) {
                try {
                    osc.stop();
                } catch {
                    // Ignore stop errors.
                }
            }
        }, CROSSFADE_MS + 40);
    } catch {
        // Ignore fade errors.
    }
}

function startAmbientLayer(name) {
    const ctx = getAudioContext();
    if (!ctx) return false;

    const profiles = {
        mist: [110, 164.81, 220],
        hearth: [130.81, 196.0, 261.63],
        crypt: [82.41, 123.47, 164.81],
        storm: [98.0, 146.83, 196.0],
        dawn: [174.61, 261.63, 349.23],
    };

    const freqs = profiles[name] ?? profiles.mist;

    try {
        if (ctx.state === "suspended") {
            ctx.resume().catch(() => {
                autoplayBlocked = true;
                notifyAudioState();
            });
        }

        const masterGain = ctx.createGain();
        const targetGain = muted ? 0.0001 : Math.max(0.0001, volume * 0.08);
        const now = ctx.currentTime;
        masterGain.gain.setValueAtTime(0.0001, now);
        masterGain.gain.linearRampToValueAtTime(targetGain, now + (prefersReducedMotion() ? 0.05 : CROSSFADE_MS / 1000));
        masterGain.connect(ctx.destination);

        const oscillators = freqs.map((freq, idx) => {
            const osc = ctx.createOscillator();
            osc.type = idx === 0 ? "sine" : "triangle";
            osc.frequency.setValueAtTime(freq, now);
            const subGain = ctx.createGain();
            subGain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.22, now);
            osc.connect(subGain);
            subGain.connect(masterGain);
            osc.start(now);
            return osc;
        });

        ambientNodes = { masterGain, oscillators };
        return true;
    } catch {
        return false;
    }
}

export function unlockAudio() {
    if (audioContext && audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
    }

    if (bgmElement && !muted && (pendingBgmPlay || bgmElement.paused)) {
        bgmElement
            .play()
            .then(() => {
                pendingBgmPlay = false;
                if (autoplayBlocked) {
                    autoplayBlocked = false;
                    notifyAudioState();
                }
            })
            .catch(() => {});
    } else if (autoplayBlocked) {
        autoplayBlocked = false;
        notifyAudioState();
    }
}

function registerUserGestureUnlock() {
    if (gestureListenerRegistered || typeof window === "undefined") return;
    gestureListenerRegistered = true;

    const unlock = () => {
        unlockAudio();
    };

    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
}

export function initAudio(project) {
    const audioConfig = project?.audio && typeof project.audio === "object" ? project.audio : {};
    const savedPrefs = loadPreferences(project);

    if (typeof savedPrefs.volume === "number" && !Number.isNaN(savedPrefs.volume)) {
        volume = clampVolume(savedPrefs.volume);
    } else {
        volume = clampVolume(audioConfig.volume ?? DEFAULT_VOLUME);
    }

    if (typeof savedPrefs.muted === "boolean") {
        muted = savedPrefs.muted;
    } else {
        muted = Boolean(audioConfig.muted);
    }

    autoplayBlocked = false;
    notifyAudioState();
    registerUserGestureUnlock();
}

export function getVolume() {
    return volume;
}

export function setVolume(nextVolume) {
    volume = clampVolume(nextVolume);
    savePreferences({ volume });

    if (bgmElement) {
        bgmElement.volume = volume;
    }

    if (ambientNodes) {
        const ctx = getAudioContext();
        if (ctx) {
            const now = ctx.currentTime;
            const target = muted ? 0.0001 : Math.max(0.0001, volume * 0.08);
            ambientNodes.masterGain.gain.setTargetAtTime(target, now, 0.05);
        }
    }

    notifyAudioState();
    return volume;
}

export function stopBgm() {
    pendingBgmPlay = false;
    currentBgmSrc = null;
    cancelActiveFade();
    stopAmbientNodes(true);

    if (bgmElement) {
        try {
            bgmElement.pause();
            bgmElement.currentTime = 0;
        } catch {
            // Ignore audio pause errors.
        }
        bgmElement = null;
    }
}

export function setBgm(src) {
    if (!src || typeof src !== "string" || src.trim() === "") {
        stopBgm();
        return;
    }

    const trimmed = src.trim();
    if (currentBgmSrc === trimmed && (bgmElement || ambientNodes)) {
        if (bgmElement && !muted && bgmElement.paused) {
            bgmElement.play().then(() => {
                pendingBgmPlay = false;
                if (autoplayBlocked) {
                    autoplayBlocked = false;
                    notifyAudioState();
                }
            }).catch(() => {
                pendingBgmPlay = true;
                autoplayBlocked = true;
                notifyAudioState();
            });
        }
        return;
    }

    const prevElement = bgmElement;
    cancelActiveFade();
    stopAmbientNodes(false);

    currentBgmSrc = trimmed;
    bgmElement = null;
    pendingBgmPlay = false;

    if (trimmed.startsWith("ambient:")) {
        if (prevElement) {
            try {
                prevElement.pause();
                prevElement.currentTime = 0;
            } catch {
                // Ignore cleanup errors.
            }
        }
        startAmbientLayer(trimmed.slice("ambient:".length).toLowerCase());
        return;
    }

    if (typeof Audio === "undefined") return;

    try {
        const nextAudio = new Audio(trimmed);
        nextAudio.loop = true;
        nextAudio.muted = muted;

        const useCrossfade =
            Boolean(prevElement) &&
            !muted &&
            !prefersReducedMotion() &&
            CROSSFADE_MS > 0;

        nextAudio.volume = useCrossfade ? 0 : volume;
        bgmElement = nextAudio;

        if (!muted) {
            nextAudio
                .play()
                .then(() => {
                    pendingBgmPlay = false;
                    if (autoplayBlocked) {
                        autoplayBlocked = false;
                        notifyAudioState();
                    }
                    if (useCrossfade && prevElement) {
                        runCrossfade(prevElement, nextAudio);
                    } else if (prevElement) {
                        try {
                            prevElement.pause();
                            prevElement.currentTime = 0;
                        } catch {
                            // Ignore cleanup errors.
                        }
                    }
                })
                .catch(() => {
                    pendingBgmPlay = true;
                    autoplayBlocked = true;
                    notifyAudioState();
                    if (prevElement) {
                        try {
                            prevElement.pause();
                            prevElement.currentTime = 0;
                        } catch {
                            // Ignore cleanup errors.
                        }
                    }
                });
        } else if (prevElement) {
            try {
                prevElement.pause();
                prevElement.currentTime = 0;
            } catch {
                // Ignore cleanup errors.
            }
        }
    } catch {
        currentBgmSrc = null;
        bgmElement = null;
    }
}

function runCrossfade(outEl, inEl) {
    fadingOutElements.add(outEl);
    const startTime = performance.now();
    const startOutVol = outEl.volume;

    const tick = now => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / CROSSFADE_MS);

        if (fadingOutElements.has(outEl)) {
            outEl.volume = Math.max(0, startOutVol * (1 - progress));
        }
        if (bgmElement === inEl) {
            inEl.volume = Math.min(volume, volume * progress);
        }

        if (progress < 1 && (fadingOutElements.has(outEl) || bgmElement === inEl)) {
            fadeAnimationId = requestAnimationFrame(tick);
        } else {
            fadeAnimationId = null;
            if (fadingOutElements.has(outEl)) {
                fadingOutElements.delete(outEl);
                try {
                    outEl.pause();
                    outEl.currentTime = 0;
                } catch {
                    // Ignore cleanup errors.
                }
            }
            if (bgmElement === inEl) {
                inEl.volume = volume;
            }
        }
    };

    fadeAnimationId = requestAnimationFrame(tick);
}

export function resetAudioForProject(project = game.project) {
    stopBgm();
    const defaultBgm = project?.audio?.bgm;
    if (typeof defaultBgm === "string" && defaultBgm.trim() !== "") {
        setBgm(defaultBgm);
    }
}

export function applySceneAudio(screen, { playSfx: shouldPlaySfx = true } = {}) {
    const audioConfig = screen?.audio;
    if (!audioConfig || typeof audioConfig !== "object") return;

    if ("bgm" in audioConfig) {
        if (!audioConfig.bgm) {
            stopBgm();
        } else if (typeof audioConfig.bgm === "string") {
            setBgm(audioConfig.bgm);
        }
    }

    if (shouldPlaySfx && typeof audioConfig.sfx === "string" && audioConfig.sfx.trim() !== "") {
        playSfx(audioConfig.sfx);
    }
}

export function playSfx(src) {
    if (muted || typeof src !== "string" || src.trim() === "") return;

    const trimmed = src.trim();
    if (trimmed.startsWith("preset:")) {
        playPresetTone(trimmed.slice("preset:".length).toLowerCase());
        return;
    }

    if (typeof Audio === "undefined") return;
    try {
        const sfx = new Audio(trimmed);
        sfx.volume = volume;
        sfx.play().catch(() => {});
    } catch {
        // Ignore playback errors in restricted environments.
    }
}

function playPresetTone(name) {
    const ctx = getAudioContext();
    if (!ctx) return;

    try {
        if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
        }

        const presets = {
            step: [{ freq: 240, duration: 0.06, delay: 0, type: "triangle" }],
            pickup: [
                { freq: 523.25, duration: 0.09, delay: 0, type: "sine" },
                { freq: 659.25, duration: 0.14, delay: 0.08, type: "sine" },
            ],
            item: [
                { freq: 523.25, duration: 0.09, delay: 0, type: "sine" },
                { freq: 659.25, duration: 0.14, delay: 0.08, type: "sine" },
            ],
            unlock: [
                { freq: 392.0, duration: 0.08, delay: 0, type: "triangle" },
                { freq: 493.88, duration: 0.08, delay: 0.07, type: "triangle" },
                { freq: 587.33, duration: 0.16, delay: 0.14, type: "triangle" },
            ],
            fanfare: [
                { freq: 523.25, duration: 0.1, delay: 0, type: "triangle" },
                { freq: 659.25, duration: 0.1, delay: 0.1, type: "triangle" },
                { freq: 783.99, duration: 0.12, delay: 0.2, type: "triangle" },
                { freq: 1046.5, duration: 0.28, delay: 0.32, type: "triangle" },
            ],
            victory: [
                { freq: 523.25, duration: 0.1, delay: 0, type: "triangle" },
                { freq: 659.25, duration: 0.1, delay: 0.1, type: "triangle" },
                { freq: 783.99, duration: 0.12, delay: 0.2, type: "triangle" },
                { freq: 1046.5, duration: 0.28, delay: 0.32, type: "triangle" },
            ],
            somber: [
                { freq: 329.63, duration: 0.16, delay: 0, type: "sine" },
                { freq: 293.66, duration: 0.18, delay: 0.15, type: "sine" },
                { freq: 220.0, duration: 0.34, delay: 0.32, type: "sine" },
            ],
        };

        const notes = presets[name] ?? [{ freq: 440, duration: 0.08, delay: 0, type: "sine" }];
        const now = ctx.currentTime;
        const peakGain = Math.max(0.02, volume * 0.18);

        for (const note of notes) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = note.type;
            osc.frequency.setValueAtTime(note.freq, now + note.delay);

            gain.gain.setValueAtTime(0.0001, now + note.delay);
            gain.gain.exponentialRampToValueAtTime(peakGain, now + note.delay + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + note.duration);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + note.delay);
            osc.stop(now + note.delay + note.duration + 0.02);
        }
    } catch {
        // Ignore Web Audio errors when autoplay is blocked.
    }
}

export function toggleMute() {
    return setMutedState(!muted);
}

export function setMutedState(nextMuted) {
    muted = Boolean(nextMuted);
    savePreferences({ muted });

    if (bgmElement) {
        bgmElement.muted = muted;
        if (muted) {
            bgmElement.pause();
            autoplayBlocked = false;
        } else if (currentBgmSrc) {
            bgmElement.volume = volume;
            bgmElement.play().then(() => {
                pendingBgmPlay = false;
                autoplayBlocked = false;
                notifyAudioState();
            }).catch(() => {
                pendingBgmPlay = true;
                autoplayBlocked = true;
                notifyAudioState();
            });
        }
    }

    if (ambientNodes) {
        const ctx = getAudioContext();
        if (ctx) {
            const now = ctx.currentTime;
            const target = muted ? 0.0001 : Math.max(0.0001, volume * 0.08);
            ambientNodes.masterGain.gain.setTargetAtTime(target, now, 0.05);
        }
    }

    notifyAudioState();
    return muted;
}
