import React, { useRef, useState } from "react";
import stringWidth from "string-width";
import type { OptimizationMode } from "../agent/optimization.js";
import { getTheme } from "../config/theme.js";
import { Box, Text, useInput } from "../ink/index.js";
import { HINT_SEPARATOR, keyHint } from "../utils/key-labels.js";
import { HoverText, pointerSelect, usePointerMotion } from "./hover-text.js";
import { wheelSelect } from "./wheel-select.js";

type Choice = { mode: OptimizationMode; save: boolean };

interface Props {
  current?: OptimizationMode;
  onDone: (choice?: Choice) => void;
}

const MODES = [
  { mode: "lean", label: "⚡ Lean", description: "Minimize cost while preserving correctness." },
  { mode: "beast", label: "◆ Beast", description: "Investigate more deeply and verify thoroughly. May cost more." },
] as const satisfies readonly { mode: OptimizationMode; label: string; description: string }[];
const LABEL_WIDTH = Math.max(...MODES.map(({ label }) => stringWidth(label))) + 4;

export function OptimizationPicker({ current, onDone }: Props) {
  usePointerMotion();
  const theme = getTheme();
  const [selected, setSelected] = useState(() => Math.max(0, MODES.findIndex(({ mode }) => mode === current)));
  const [save, setSave] = useState(false);
  // Input can arrive in one terminal read, before React has repainted.
  const selectedRef = useRef(selected);
  const saveRef = useRef(save);
  const finished = useRef(false);

  const finish = (choice?: Choice) => {
    if (finished.current) return;
    finished.current = true;
    onDone(choice);
  };
  const highlight = (index: number) => {
    if (finished.current) return;
    selectedRef.current = index;
    setSelected(index);
  };
  const toggleSave = () => {
    if (finished.current) return;
    saveRef.current = !saveRef.current;
    setSave(saveRef.current);
  };
  const move = (delta: number) => highlight((selectedRef.current + delta + MODES.length) % MODES.length);
  const apply = (index = selectedRef.current) => finish({ mode: MODES[index]!.mode, save: saveRef.current });
  const cancel = () => finish();

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === "c")) cancel();
    else if (key.upArrow || key.downArrow) move(key.upArrow ? -1 : 1);
    else if (input === " " && !key.ctrl && !key.meta) toggleSave();
    else if (key.return) apply();
  });

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.bannerColor} paddingX={1}>
      <Text bold color={theme.bannerColor}>Optimization mode</Text>
      <Box flexDirection="column" marginTop={1} onWheel={wheelSelect(move)}>
        {MODES.map(({ mode, label, description }, index) => {
          const active = index === selected;
          return (
            <Box key={mode} onMouseMove={pointerSelect(() => highlight(index))} onClick={() => apply(index)}>
              <Box width={LABEL_WIDTH} flexShrink={0}>
                <Text bold={active} inverse={active} color={active ? theme.promptColor : undefined}>
                  {active ? "❯ " : "  "}{label}
                </Text>
              </Box>
              <Text><Text dimColor>{description}</Text>{mode === current ? " · current" : ""}</Text>
            </Box>
          );
        })}
      </Box>
      <HoverText onClick={toggleSave} color={save ? theme.promptColor : undefined}>
        {save ? "[x] " : "[ ] "}Save as default for future sessions
      </HoverText>
      <Box marginTop={1} flexWrap="wrap">
        <Text dimColor>{keyHint(["up", "down"], "Navigate") + HINT_SEPARATOR + keyHint("space", "Toggle save") + HINT_SEPARATOR}</Text>
        <HoverText onClick={() => apply()}>{keyHint("enter", "Apply")}</HoverText>
        <Text dimColor>{HINT_SEPARATOR}</Text>
        <HoverText onClick={cancel}>{keyHint("escape", "Cancel")}</HoverText>
      </Box>
    </Box>
  );
}
