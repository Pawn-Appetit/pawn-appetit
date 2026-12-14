import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { BoardTab } from "@/features/boards/components/BoardTab";
import type { Tab } from "@/utils/tabs";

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
  document.execCommand ??= () => false;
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function mouse(type: string, target: Element, init: MouseEventInit = {}) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
}

const tab: Tab = { name: "Analysis", value: "tab-1", type: "analysis" };

async function renderTab(closeTab = vi.fn<(v: string) => void>()) {
  const noop = () => undefined;
  await act(async () => {
    root.render(
      <MantineProvider>
        <BoardTab
          tab={tab}
          setActiveTab={noop}
          closeTab={closeTab}
          renameTab={noop}
          duplicateTab={noop}
          closeOtherTabs={noop}
          closeTabsToRight={noop}
          selected
        />
      </MantineProvider>,
    );
  });
  return closeTab;
}

async function openMenuItem(label: string) {
  const tabElement = container.querySelector("[contenteditable]")!.parentElement!;
  await act(async () => {
    mouse("contextmenu", tabElement, { button: 2, clientX: 10, clientY: 10 });
    await sleep(50);
  });
  const item = Array.from(document.querySelectorAll("[data-menu-item]")).find(
    (el) => el.textContent === label,
  );
  expect(item).toBeDefined();
  return item!;
}

test("tab menu item still runs when the click is slow (mousedown, pause, mouseup)", async () => {
  const closeTab = await renderTab();
  const item = await openMenuItem("Close Tab");

  await act(async () => {
    mouse("mousedown", item);
    await sleep(400);
  });
  await act(async () => {
    mouse("mouseup", item);
    mouse("click", item);
  });

  expect(closeTab).toHaveBeenCalledWith("tab-1");
});

test("Rename Tab keeps focus on the title after the menu closes", async () => {
  await renderTab();
  const item = await openMenuItem("Rename Tab");

  await act(async () => {
    mouse("mousedown", item);
    mouse("mouseup", item);
    mouse("click", item);
    await sleep(100);
  });

  const title = container.querySelector("[contenteditable]")!;
  expect(title.getAttribute("contenteditable")).toBe("true");
  expect(document.activeElement).toBe(title);
});
