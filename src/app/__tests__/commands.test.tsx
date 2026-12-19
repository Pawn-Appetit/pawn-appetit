import { describe, expect, test } from "vitest";
import type { NavigateFn } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { buildAppCommands, commandsToMenuGroups, commandsToSpotlightActions } from "@/app/commands";
import type { KeyDef } from "@/state/keybindings";

const keyMap = new Proxy<Record<string, KeyDef>>(
  {},
  {
    get: (_target, property) => ({
      name: String(property),
      keys: `mod+${String(property).toLowerCase()}`,
    }),
  },
);

const t = ((key: string, fallbackOrOptions?: string | { defaultValue?: string }) => {
  if (typeof fallbackOrOptions === "string") return fallbackOrOptions;
  return fallbackOrOptions?.defaultValue ?? key;
}) as TFunction;
const noop = () => undefined;
const navigate = noop as unknown as NavigateFn;

function buildCommands(overrides: Partial<Parameters<typeof buildAppCommands>[0]> = {}) {
  return buildAppCommands({
    navigate,
    t,
    keyMap,
    hasActiveTab: true,
    hasBoardTab: true,
    engineRunning: false,
    openImport: noop,
    createNewTab: noop,
    createPlayTab: noop,
    createAnalysisTab: noop,
    createPuzzleTab: noop,
    closeCurrentTab: noop,
    closeOtherTabs: noop,
    ...overrides,
  });
}

describe("application command registry", () => {
  test("marks unsupported board actions as disabled with a reason", () => {
    const commands = buildCommands({ hasBoardTab: true });
    const saveCommand = commands.find((command) => command.id === "game.save");

    expect(saveCommand?.disabled).toBe(true);
    expect(saveCommand?.disabledReason).toBe("Open a board tab first");
  });

  test("omits disabled commands from spotlight actions", () => {
    const commands = buildCommands({ hasActiveTab: false, hasBoardTab: false });
    const actions = commandsToSpotlightActions(commands);
    const serialized = JSON.stringify(actions);

    expect(serialized).not.toContain("game.closeCurrentTab");
    expect(serialized).not.toContain("game.save");
  });

  test("derives menu groups from command menu metadata", () => {
    const commands = buildCommands({
      saveCurrentGame: noop,
      copyFen: noop,
      copyPgn: noop,
    });

    const groups = commandsToMenuGroups(commands, (shortcut) => shortcut.toUpperCase());
    const fileGroup = groups.find((group) => group.label === "features.menu.file");

    expect(fileGroup?.options.map((option) => option.id)).toContain("game.importPgn");
    expect(fileGroup?.options.map((option) => option.id)).toContain("game.save");
  });

  test("uses readable navigation labels and descriptions when translations are missing", () => {
    const commands = buildCommands();
    const analysisCommand = commands.find((command) => command.id === "nav.analysis");

    expect(analysisCommand?.label).toBe("Analysis");
    expect(analysisCommand?.description).toBe("Open Analysis");
  });

  test("reflects engine state in labels and disabled commands", () => {
    const stoppedCommands = buildCommands({
      hasBoardTab: true,
      engineRunning: false,
      toggleEngine: noop,
    });
    const stoppedToggle = stoppedCommands.find((command) => command.id === "engine.toggle");
    const stoppedStop = stoppedCommands.find((command) => command.id === "engine.stop");

    expect(stoppedToggle?.label).toBe("Start engine");
    expect(stoppedStop?.disabled).toBe(true);

    const runningCommands = buildCommands({
      hasBoardTab: true,
      engineRunning: true,
      toggleEngine: noop,
      stopEngine: noop,
    });
    const runningToggle = runningCommands.find((command) => command.id === "engine.toggle");
    const runningStop = runningCommands.find((command) => command.id === "engine.stop");

    expect(runningToggle?.label).toBe("Stop engine");
    expect(runningStop?.disabled).toBe(false);
  });

  test("exposes Zen Mode toggle command in Spotlight and View menu", () => {
    const inactiveCommands = buildCommands({ zenMode: false, toggleZenMode: noop });
    const inactiveZen = inactiveCommands.find((c) => c.id === "workspace.toggleZenMode");
    expect(inactiveZen?.label).toBe("Zen Mode");
    expect(inactiveZen?.disabled).toBe(false);

    const activeCommands = buildCommands({ zenMode: true, toggleZenMode: noop });
    const activeZen = activeCommands.find((c) => c.id === "workspace.toggleZenMode");
    expect(activeZen?.label).toBe("Exit Zen Mode");

    const groups = commandsToMenuGroups(inactiveCommands, (shortcut) => shortcut.toUpperCase());
    const viewGroup = groups.find((group) => group.label === "features.menu.view");
    expect(viewGroup?.options.map((option) => option.id)).toContain("workspace.toggleZenMode");
  });

  test("exposes Fullscreen toggle command in Spotlight and View menu", () => {
    let toggled = 0;
    const toggleFullscreen = () => {
      toggled += 1;
    };

    const inactiveCommands = buildCommands({ isFullscreen: false, toggleFullscreen });
    const inactiveFs = inactiveCommands.find((c) => c.id === "workspace.toggleFullscreen");
    expect(inactiveFs?.label).toBe("Toggle Full Screen");
    expect(inactiveFs?.disabled).toBe(false);
    inactiveFs?.action();
    expect(toggled).toBe(1);

    const activeCommands = buildCommands({ isFullscreen: true, toggleFullscreen });
    const activeFs = activeCommands.find((c) => c.id === "workspace.toggleFullscreen");
    expect(activeFs?.label).toBe("Exit Fullscreen");

    const groups = commandsToMenuGroups(inactiveCommands, (shortcut) => shortcut.toUpperCase());
    const viewGroup = groups.find((group) => group.label === "features.menu.view");
    expect(viewGroup?.options.map((option) => option.id)).toContain("workspace.toggleFullscreen");
  });
});
