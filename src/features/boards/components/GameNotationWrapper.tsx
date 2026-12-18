import { Portal, Stack } from "@mantine/core";
import { useAtomValue } from "jotai";
import React, { memo, type ReactNode, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import GameNotation from "@/components/GameNotation";
import MoveControls from "@/components/MoveControls";
import { ResponsiveLoadingWrapper } from "@/components/ResponsiveLoadingWrapper";
import { ResponsiveSkeleton } from "@/components/ResponsiveSkeleton";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { zenModeAtom } from "@/state/atoms";

interface GameNotationWrapperProps {
  topBar?: boolean;
  editingMode?: boolean;
  editingCard?: React.ReactNode;
  isLoading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  children?: ReactNode;
}

function GameNotationWrapper({
  topBar = false,
  editingMode = false,
  editingCard,
  isLoading = false,
  error = null,
  onRetry,
  children = null,
}: GameNotationWrapperProps) {
  const { t } = useTranslation();
  const { layout } = useResponsiveLayout();
  const zenMode = useAtomValue(zenModeAtom);
  const [isInitializing, setIsInitializing] = useState(false);
  const [initializationError, setInitializationError] = useState<Error | null>(null);

  // Error handling for analysis panel initialization
  const handleRetry = useCallback(() => {
    setInitializationError(null);
    setIsInitializing(false);
    onRetry?.();
  }, [onRetry]);

  // Calculate responsive positioning
  const positioning = useMemo(() => {
    const isNotationUnderBoard = layout.gameNotationUnderBoard;

    return {
      isNotationUnderBoard,
      portalTarget: isNotationUnderBoard ? "#bottom" : "#moves",
      stackDirection: isNotationUnderBoard ? ("column" as const) : ("column" as const),
      gap: isNotationUnderBoard ? "md" : "xs",
    };
  }, [layout.gameNotationUnderBoard]);

  if (zenMode) {
    return null;
  }

  // Show loading state
  if (isLoading || isInitializing) {
    return (
      <ResponsiveLoadingWrapper isLoading={true}>
        <ResponsiveSkeleton type="default" />
      </ResponsiveLoadingWrapper>
    );
  }

  // Show error state
  if (error || initializationError) {
    return (
      <Stack align="center" gap="md">
        <div>{t("errors.failedToLoadGameAnalysis")}</div>
        <button type="button" onClick={handleRetry}>
          {t("common.reset")}
        </button>
      </Stack>
    );
  }

  // Render the analysis panels
  // If children are provided and they're not just MoveControls, render only those (like VariantsNotation)
  // Otherwise, render GameNotation with optional additional children (like MoveControls)
  const hasCustomNotation = React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type !== MoveControls,
  );

  const analysisContent = (
    <Stack h="100%" gap={positioning.gap} style={{ flexDirection: positioning.stackDirection }}>
      {editingMode && editingCard ? (
        editingCard
      ) : hasCustomNotation ? (
        // Custom notation component (like VariantsNotation) - render only those
        children
      ) : (
        // Default: render GameNotation with optional additional children (like MoveControls)
        <>
          <GameNotation topBar={topBar} />
          {children}
        </>
      )}
    </Stack>
  );

  // Position the analysis content based on layout
  if (positioning.isNotationUnderBoard) {
    // Position under the board for mobile/small screens
    return (
      <Portal target={positioning.portalTarget} style={{ height: "100%" }}>
        {analysisContent}
      </Portal>
    );
  }

  // Position in side panel for desktop/large screens
  return (
    <Portal target={positioning.portalTarget} style={{ height: "100%" }}>
      {analysisContent}
    </Portal>
  );
}

export default memo(GameNotationWrapper);
