import { MantineProvider } from "@mantine/core";
import { parseUci } from "chessops";
import { createStore, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { TreeStateContext } from "@/components/TreeStateContext";
import BoardGame from "@/features/boards/components/BoardGame";
import { activeTabAtom, currentGameStateAtom, tabsAtom } from "@/state/atoms";
import { createTreeStore } from "@/state/store/tree";

const game = vi.hoisted(() => ({ start: () => {} }));

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => undefined }));
vi.mock("@/bindings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/bindings")>()),
  commands: { killEngines: async () => undefined },
  events: { bestMovesPayload: { listen: async () => () => undefined } },
}));
vi.mock("@tauri-apps/plugin-fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/plugin-fs")>()),
  readTextFile: async () => "[]",
}));
vi.mock("@/utils/sound", () => ({ playSound: () => undefined }));
vi.mock("@/hooks/useResponsiveLayout", () => ({
  useResponsiveLayout: () => ({ layout: { chessBoard: { layoutType: "mobile" } } }),
}));
vi.mock("@/features/boards/components/GameNotationWrapper", () => ({ default: () => null }));
vi.mock("@/features/boards/components/ResponsiveBoard", () => ({
  default: ({ startGame }: { startGame: () => void }) => {
    game.start = startGame;
    return null;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

test("a draw by repetition ends the game and a new one can be started", async () => {
  const atoms = createStore();
  atoms.set(tabsAtom, [{ name: "Play", value: "tab-1", type: "play" }]);
  atoms.set(activeTabAtom, "tab-1");
  const tree = createTreeStore();
  await act(async () => {
    root.render(
      <Provider store={atoms}>
        <MantineProvider>
          <TreeStateContext.Provider value={tree}>
            <BoardGame />
          </TreeStateContext.Provider>
        </MantineProvider>
      </Provider>,
    );
  });
  await act(async () => game.start());
  expect(atoms.get(currentGameStateAtom)).toBe("playing");

  for (const uci of ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"]) {
    await act(async () => tree.getState().appendMove({ payload: parseUci(uci)! }));
  }
  expect(atoms.get(currentGameStateAtom)).toBe("gameOver");

  // Longer than the default time control of three minutes
  await act(async () => vi.advanceTimersByTime(200_000));
  expect(tree.getState().headers.result).toBe("1/2-1/2");

  await act(async () => game.start());
  expect(atoms.get(currentGameStateAtom)).toBe("playing");
  expect(tree.getState().headers.result).toBe("*");
});
