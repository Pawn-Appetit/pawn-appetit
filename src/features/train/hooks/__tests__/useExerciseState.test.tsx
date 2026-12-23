import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  type PracticeCategory,
  type PracticeExercise,
  practices,
} from "@/features/train/constants/practices";
import { useExerciseState } from "../useExerciseState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

let root: Root;
let state: ReturnType<typeof useExerciseState<PracticeExercise, PracticeCategory>>;

function Harness() {
  state = useExerciseState<PracticeExercise, PracticeCategory>({ completeOnCorrectMove: false });
  return null;
}

beforeEach(() => {
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
});

test("starts on the initial position", () => {
  expect(state.currentFen).toBe(INITIAL_FEN);
});

test("opening a practice exercise directly loads its position", () => {
  for (const category of practices) {
    act(() => state.handleCategorySelect(category));
    expect(state.currentFen).toBe(category.exercises[0].gameData.fen);

    for (const exercise of category.exercises) {
      act(() => state.handleExerciseSelect(exercise));
      expect(state.currentFen).toBe(exercise.gameData.fen);
    }
  }
});

test("retrying an exercise goes back to its own position", () => {
  const category = practices[0];
  const exercise = category.exercises[category.exercises.length - 1];
  act(() => state.handleCategorySelect(category));
  act(() => state.handleExerciseSelect(exercise));
  act(() => state.setCurrentFen(INITIAL_FEN));
  act(() => state.resetExercise());
  expect(state.currentFen).toBe(exercise.gameData.fen);
});
