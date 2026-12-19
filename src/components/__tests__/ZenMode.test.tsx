import { MantineProvider } from "@mantine/core";
import { createStore, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import ZenModeOverlay from "@/components/ZenModeOverlay";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { zenModeAtom } from "@/state/atoms";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function LayoutProbe({
  onResult,
}: {
  onResult: (res: ReturnType<typeof useResponsiveLayout>) => void;
}) {
  const result = useResponsiveLayout();
  onResult(result);
  return null;
}

describe("Zen Mode", () => {
  test("ZenModeOverlay renders only when zenModeAtom is true and exits on click", async () => {
    const store = createStore();
    store.set(zenModeAtom, false);

    await act(async () => {
      root.render(
        <Provider store={store}>
          <MantineProvider>
            <ZenModeOverlay />
          </MantineProvider>
        </Provider>,
      );
    });

    expect(container.querySelector("button")).toBeNull();

    await act(async () => {
      store.set(zenModeAtom, true);
    });

    const exitButton = container.querySelector("button");
    expect(exitButton).not.toBeNull();

    await act(async () => {
      exitButton!.click();
    });

    expect(store.get(zenModeAtom)).toBe(false);
    expect(container.querySelector("button")).toBeNull();
  });

  test("useResponsiveLayout collapses AppShell chrome in Zen Mode", async () => {
    const store = createStore();
    let latest: ReturnType<typeof useResponsiveLayout> | null = null;

    await act(async () => {
      root.render(
        <Provider store={store}>
          <MantineProvider>
            <LayoutProbe onResult={(res) => (latest = res)} />
          </MantineProvider>
        </Provider>,
      );
    });

    expect(latest!.layout.appShellProps.header?.collapsed).toBe(false);
    expect(latest!.layout.appShellProps.footer?.collapsed).toBe(false);
    expect(latest!.layout.appShellProps.navbar?.collapsed).toEqual({
      desktop: false,
      mobile: true,
    });

    await act(async () => {
      store.set(zenModeAtom, true);
    });

    expect(latest!.layout.appShellProps.header?.collapsed).toBe(true);
    expect(latest!.layout.appShellProps.footer?.collapsed).toBe(true);
    expect(latest!.layout.appShellProps.navbar?.collapsed).toEqual({
      desktop: true,
      mobile: true,
    });
    expect(latest!.headerOffset).toBe("0rem");
    expect(latest!.footerOffset).toBe("0rem");
  });
});
