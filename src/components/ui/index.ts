/** Shared UI components for the redesigned app (docs/UI_DESIGN.md, "Shared components"). */

export { Button, type ButtonProps, type ButtonVariant } from "./Button";
export { Chip, type ChipProps, type ChipVariant } from "./Chip";
export { ColorFrame, type ColorFrameProps } from "./ColorFrame";
export { DoubleFrame } from "./DoubleFrame";
export { EmptyState, type EmptyStateAction } from "./EmptyState";
export { FRAME_PATHS, type AbilityFrameKind, type FrameKind, type StatFrameKind } from "./frameData";
export { MAX_PIPS, Pips, ResourceTracker, nextPipValue } from "./Pips";
export { Popup, PopupProvider, usePopup, type PopupAction, type PopupController, type PopupOptions, type PopupProps } from "./Popup";
export { RadioCard } from "./RadioCard";
export { SegmentedControl, type SegmentOption } from "./SegmentedControl";
export { Stepper, clamp, type StepperProps } from "./Stepper";
export { SubBox, type SubBoxProps } from "./SubBox";
export { Switch } from "./Switch";
export { TaperedDivider } from "./TaperedDivider";
