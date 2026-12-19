import { ActionIcon, Tooltip } from "@mantine/core";
import { IconMinimize } from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { zenModeAtom } from "@/state/atoms";
import { keyMapAtom } from "@/state/keybindings";
import { formatHotkeyDisplay } from "@/utils/formatHotkey";
import * as classes from "./ZenModeOverlay.css";

export default function ZenModeOverlay() {
  const { t } = useTranslation();
  const [zenMode, setZenMode] = useAtom(zenModeAtom);
  const keyMap = useAtomValue(keyMapAtom);

  if (!zenMode) return null;

  const shortcut = formatHotkeyDisplay(keyMap.TOGGLE_ZEN_MODE.keys);
  const label = t("commands.exitZenMode", "Exit Zen Mode");

  return (
    <div className={classes.overlay}>
      <Tooltip label={`${label} (${shortcut})`} position="left">
        <ActionIcon
          size="md"
          variant="subtle"
          color="gray"
          onClick={() => setZenMode(false)}
          aria-label={label}
        >
          <IconMinimize size="1rem" />
        </ActionIcon>
      </Tooltip>
    </div>
  );
}
