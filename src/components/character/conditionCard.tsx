/**
 * A condition's card (long press on its badge in the Conditions box, or a tap
 * on it in a breakdown): what it does to the sheet, with a switch for each
 * effect, and its rules text.
 */

import React, { useMemo } from "react";
import type { PopupController } from "../ui";
import { conditionEffectList, conditionSourceKey, conditionsWithin, nameOfCondition } from "../../engine/conditionEffects";
import { useCharacterStore } from "../../store/characterStore";
import { DeletedNote } from "../custom/DeletedNote";
import { EffectSwitches } from "../notes/featurePopups";

/**
 * Opens a condition's card.
 *
 * Side effects: opens a popup; its switches save the character's settings.
 *
 * @param popup - The popup controller.
 * @param id - The condition's content id.
 */
export function openCondition(popup: PopupController, id: string): void {
	popup.open({
		title: nameOfCondition(id, Object.values(useCharacterStore.getState().activeConditionRows)),
		subtitle: "Condition",
		testID: "condition-rules",
		children: <ConditionPanel id={id} />,
	});
}

/**
 * The effects of a condition with their switches, then its text. A custom one that was deleted, or that it brings, says so first.
 *
 * @param props.id - The condition's content id.
 * @returns The panel.
 */
function ConditionPanel({ id }: { id: string }) {
	const rows = useCharacterStore((s) => s.activeConditionRows);
	const classes = useCharacterStore((s) => s.activeClasses);
	const overrides = useCharacterStore((s) => s.activeSettings.featureOverrides);
	// Read for this condition alone, so the card also works after the condition has ended.
	const effects = useMemo(() => conditionEffectList([{ conditionContentId: id }], rows, classes, overrides), [id, rows, classes, overrides]);
	const deleted = useMemo(() => [...conditionsWithin(id, rows).values()].filter((each) => rows[each]?.deletedAt), [id, rows]);
	return (
		<>
			{deleted.map((each) => (
				<DeletedNote key={each} kind="condition" id={each} brought={each === id ? undefined : rows[each].name} />
			))}
			<EffectSwitches sourceKey={conditionSourceKey(id)} effects={effects} what="condition" text={rows[id]?.description ?? "No rules text for this condition."} />
		</>
	);
}
