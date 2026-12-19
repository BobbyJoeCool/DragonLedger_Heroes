/** The gesture layer: tap / long press, haptics, and drag and drop (docs/UI_DESIGN.md, "Interaction rules"). */

export { contains, findDropZone, type Point, type Rect, type ZoneHit } from "./drag";
export { DRAG_START_DISTANCE, Draggable, type DragActivation, type DraggableProps } from "./Draggable";
export { DragProvider, DropZone, useDrag, type DragController, type DropZoneProps, type ZoneEntry } from "./DragProvider";
export { longPressHaptic, longPressHapticsEnabled } from "./haptics";
export { LONG_PRESS_MS, Touchable, type TouchableProps } from "./Touchable";
