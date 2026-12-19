import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { env } from "@/utils/detectEnvironment";

let wasMaximizedBeforeFullscreen = false;

export function resetFullscreenTracking(): void {
    wasMaximizedBeforeFullscreen = false;
}

export async function getFullscreenState(): Promise<boolean> {
    if (env.isDesktop()) {
        return getCurrentWebviewWindow().isFullscreen();
    }
    if (typeof document === "undefined") {
        return false;
    }
    return Boolean(document.fullscreenElement);
}

export async function setFullscreenState(fullscreen: boolean): Promise<boolean> {
    if (env.isDesktop()) {
        const webviewWindow = getCurrentWebviewWindow();
        const isWindows = env.getPlatform() === "windows";

        if (fullscreen) {
            if (isWindows && !(await webviewWindow.isFullscreen())) {
                const isMax = await webviewWindow.isMaximized();
                wasMaximizedBeforeFullscreen = isMax;
                if (isMax) {
                    await webviewWindow.unmaximize();
                }
            }
            await webviewWindow.setFullscreen(true);
        } else {
            await webviewWindow.setFullscreen(false);
            if (isWindows && wasMaximizedBeforeFullscreen) {
                wasMaximizedBeforeFullscreen = false;
                if (!(await webviewWindow.isMaximized())) {
                    await webviewWindow.toggleMaximize();
                }
            }
        }
        return fullscreen;
    }
    if (typeof document === "undefined") {
        return false;
    }
    if (fullscreen) {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
        }
    } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
    }
    return Boolean(document.fullscreenElement);
}

export async function toggleWindowFullscreen(): Promise<boolean> {
    const current = await getFullscreenState();
    return setFullscreenState(!current);
}
