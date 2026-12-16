import { game } from "./main.js";
import { loadPreferences, savePreferences } from "./storage.js";

const DEFAULT_VOLUME = 0.6;

let currentBgmSrc = null;
let bgmElement = null;
let pendingBgmPlay = false;
let audioContext = null;
let muted = false;
let volume = DEFAULT_VOLUME;
let gestureListenerRegistered = false;

function clampVolume(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return DEFAULT_VOLUME;
    return Math.min(1, Math.max(0, num));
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

function registerUserGestureUnlock() {
    if (gestureListenerRegistered || typeof window === "undefined") return;
    gestureListenerRegistered = true;

    const unlock = () => {
        if (audioContext && audioContext.state === "suspended") {
            audioContext.resume().catch(() => {});
        }
        if (pendingBgmPlay && bgmElement && !muted) {
            bgmElement
                .play()
                .then(() => {
                    pendingBgmPlay = false;
                })
                .catch(() => {});
        }
    };

    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
}

export function initAudio(project) {
    const audioConfig = project?.audio && typeof project.audio === "object" ? project.audio : {};
    volume = clampVolume(audioConfig.volume ?? DEFAULT_VOLUME);

    const savedPrefs = loadPreferences(project);
    if (typeof savedPrefs.muted === "boolean") {
        muted = savedPrefs.muted;
    } else {
        muted = Boolean(audioConfig.muted);
    }

    game.audioMuted = muted;
    registerUserGestureUnlock();
}

export function stopBgm() {
    pendingBgmPlay = false;
    currentBgmSrc = null;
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
    if (currentBgmSrc === trimmed && bgmElement) {
        if (!muted && bgmElement.paused) {
            bgmElement.play().catch(() => {
                pendingBgmPlay = true;
            });
        }
        return;
    }

    stopBgm();
    currentBgmSrc = trimmed;

    if (typeof Audio === "undefined") return;

    try {
        const audio = new Audio(trimmed);
        audio.loop = true;
        audio.volume = volume;
        audio.muted = muted;
        bgmElement = audio;

        if (!muted) {
            audio.play().catch(() => {
                pendingBgmPlay = true;
            });
        }
    } catch {
        currentBgmSrc = null;
        bgmElement = null;
    }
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
    muted = !muted;
    game.audioMuted = muted;
    savePreferences({ muted });

    if (bgmElement) {
        bgmElement.muted = muted;
        if (muted) {
            bgmElement.pause();
        } else if (currentBgmSrc) {
            bgmElement.play().catch(() => {
                pendingBgmPlay = true;
            });
        }
    }

    return muted;
}
