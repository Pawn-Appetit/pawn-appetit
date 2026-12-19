import { afterEach, describe, expect, test, vi } from "vitest";

const isFullscreenMock = vi.fn<() => Promise<boolean>>();
const setFullscreenMock = vi.fn<(fullscreen: boolean) => Promise<void>>();
const isMaximizedMock = vi.fn<() => Promise<boolean>>();
const unmaximizeMock = vi.fn<() => Promise<void>>();
const toggleMaximizeMock = vi.fn<() => Promise<void>>();
const isDesktopMock = vi.fn<() => boolean>();
const getPlatformMock = vi.fn<() => string>();

vi.mock("@tauri-apps/api/webviewWindow", () => ({
    getCurrentWebviewWindow: () => ({
        isFullscreen: isFullscreenMock,
        setFullscreen: setFullscreenMock,
        isMaximized: isMaximizedMock,
        unmaximize: unmaximizeMock,
        toggleMaximize: toggleMaximizeMock,
    }),
}));

vi.mock("@/utils/detectEnvironment", () => ({
    env: {
        isDesktop: () => isDesktopMock(),
        getPlatform: () => getPlatformMock(),
    },
}));

import {
    getFullscreenState,
    resetFullscreenTracking,
    setFullscreenState,
    toggleWindowFullscreen,
} from "@/utils/fullscreen";

afterEach(() => {
    vi.clearAllMocks();
    resetFullscreenTracking();
    Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        value: null,
    });
});

describe("fullscreen utilities", () => {
    test("toggles fullscreen via Tauri webviewWindow on desktop (non-Windows)", async () => {
        isDesktopMock.mockReturnValue(true);
        getPlatformMock.mockReturnValue("linux");
        isFullscreenMock.mockResolvedValueOnce(false);
        setFullscreenMock.mockResolvedValue(undefined);

        const entered = await toggleWindowFullscreen();
        expect(entered).toBe(true);
        expect(setFullscreenMock).toHaveBeenCalledWith(true);
        expect(unmaximizeMock).not.toHaveBeenCalled();

        isFullscreenMock.mockResolvedValueOnce(true);
        const exited = await toggleWindowFullscreen();
        expect(exited).toBe(false);
        expect(setFullscreenMock).toHaveBeenLastCalledWith(false);
        expect(toggleMaximizeMock).not.toHaveBeenCalled();
    });

    test("unmaximizes before entering fullscreen and restores maximize on exit on Windows", async () => {
        isDesktopMock.mockReturnValue(true);
        getPlatformMock.mockReturnValue("windows");
        const callOrder: string[] = [];

        isFullscreenMock.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
        isMaximizedMock.mockResolvedValueOnce(true);
        unmaximizeMock.mockImplementation(async () => {
            callOrder.push("unmaximize");
        });
        setFullscreenMock.mockImplementation(async (fs) => {
            callOrder.push(`setFullscreen(${fs})`);
        });
        toggleMaximizeMock.mockImplementation(async () => {
            callOrder.push("toggleMaximize");
        });

        const entered = await toggleWindowFullscreen();
        expect(entered).toBe(true);
        expect(callOrder).toEqual(["unmaximize", "setFullscreen(true)"]);

        isFullscreenMock.mockResolvedValueOnce(true);
        isMaximizedMock.mockResolvedValueOnce(false);

        const exited = await toggleWindowFullscreen();
        expect(exited).toBe(false);
        expect(callOrder).toEqual([
            "unmaximize",
            "setFullscreen(true)",
            "setFullscreen(false)",
            "toggleMaximize",
        ]);
    });

    test("does not re-maximize on exit on Windows if window was not maximized before fullscreen", async () => {
        isDesktopMock.mockReturnValue(true);
        getPlatformMock.mockReturnValue("windows");
        isFullscreenMock.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
        isMaximizedMock.mockResolvedValueOnce(false);
        setFullscreenMock.mockResolvedValue(undefined);

        await toggleWindowFullscreen();
        expect(unmaximizeMock).not.toHaveBeenCalled();

        isFullscreenMock.mockResolvedValueOnce(true);
        await toggleWindowFullscreen();
        expect(toggleMaximizeMock).not.toHaveBeenCalled();
    });

    test("falls back to Document Fullscreen API on web", async () => {
        isDesktopMock.mockReturnValue(false);
        getPlatformMock.mockReturnValue("web-desktop");

        let fsElement: Element | null = null;
        Object.defineProperty(document, "fullscreenElement", {
            configurable: true,
            get: () => fsElement,
        });

        const requestFullscreen = vi.fn<() => Promise<void>>(async () => {
            fsElement = document.documentElement;
        });
        const exitFullscreen = vi.fn<() => Promise<void>>(async () => {
            fsElement = null;
        });

        document.documentElement.requestFullscreen = requestFullscreen;
        document.exitFullscreen = exitFullscreen;

        expect(await getFullscreenState()).toBe(false);

        const entered = await toggleWindowFullscreen();
        expect(entered).toBe(true);
        expect(requestFullscreen).toHaveBeenCalledTimes(1);

        const exited = await toggleWindowFullscreen();
        expect(exited).toBe(false);
        expect(exitFullscreen).toHaveBeenCalledTimes(1);

        expect(await setFullscreenState(false)).toBe(false);
        expect(exitFullscreen).toHaveBeenCalledTimes(1);
    });
});
