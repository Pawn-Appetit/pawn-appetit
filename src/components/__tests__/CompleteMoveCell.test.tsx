import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import CompleteMoveCell from "@/components/CompleteMoveCell";
import { TreeStateContext } from "@/components/TreeStateContext";
import { createTreeStore } from "@/state/store/tree";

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function mouse(type: string, target: Element, init: MouseEventInit = {}) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
}

test("context menu item still runs when the click is slow (mousedown, pause, mouseup)", async () => {
  const store = createTreeStore();
  const deleteMove = vi.fn<(path?: number[]) => void>();
  store.setState({ deleteMove });

  await act(async () => {
    root.render(
      <MantineProvider>
        <TreeStateContext.Provider value={store}>
          <CompleteMoveCell
            movePath={[0]}
            halfMoves={1}
            move="e4"
            fen="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
            comment=""
            annotations={[]}
            showComments={false}
          />
        </TreeStateContext.Provider>
      </MantineProvider>,
    );
  });

  const moveButton = container.querySelector("button");
  expect(moveButton).not.toBeNull();

  await act(async () => {
    mouse("contextmenu", moveButton!, { button: 2, clientX: 10, clientY: 10 });
    await sleep(50);
  });

  const deleteItem = Array.from(document.querySelectorAll("[data-menu-item]")).find((el) =>
    el.textContent?.includes("features.menu.deleteMove"),
  );
  expect(deleteItem).toBeDefined();

  await act(async () => {
    mouse("mousedown", deleteItem!);
    await sleep(400);
  });
  await act(async () => {
    mouse("mouseup", deleteItem!);
    mouse("click", deleteItem!);
  });

  expect(deleteMove).toHaveBeenCalledWith([0]);
});
