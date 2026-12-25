/**
 * Component tests for the Character Builder screen: the seven steps in the
 * 2024 order, Next held back until a step's pick is made, the draft saved as
 * it changes, Review's missing items and Edit links, Create character, and
 * Cancel's keep-or-discard question. Content and the builder's writes are
 * mocked; the rules and the draft model are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { DragProvider } from "../../components/gestures/DragProvider";
import { CreateWizardScreen } from "../../screens/wizard/CreateWizardScreen";
import { stepReady } from "../../screens/wizard/CreateWizardScreen";
import { draftCardText } from "../../screens/wizard/steps/ReviewStep";
import { useCharacterStore } from "../../store/characterStore";
import { initialWizardState, type WizardState } from "../../screens/wizard/WizardState";
import type { BuilderContent } from "../../data/builder";
import type { ContentBackground, ContentClass, ContentFeature, ContentRace } from "../../types/content";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

/**
 * A content feature row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param extra - Other fields.
 * @returns The row.
 */
function feature(id: string, name: string, extra: Partial<ContentFeature> = {}): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null, ...extra };
}

const mockContent: BuilderContent = {
	classes: [
		{
			id: "fighter",
			sourceId: "srd2024",
			name: "Fighter",
			hitDie: 10,
			casterType: "NONE",
			progression: JSON.stringify([{ level: 1, featureId: "fighter_style" }]),
			description: null,
		} as ContentClass,
	],
	subclasses: [],
	races: [{ id: "dwarf", sourceId: "srd2024", name: "Dwarf", size: "medium", speed: 30, featureIds: "[]" } as unknown as ContentRace],
	backgrounds: [
		{ id: "soldier", sourceId: "srd2024", name: "Soldier", skillProficiencies: '["Athletics"]', toolProficiencies: "[]", equipment: "", featureIds: '["soldier_asi"]' } as unknown as ContentBackground,
	],
	feats: [feature("defense", "Defense", { featureType: "FEAT_FIGHTING_STYLE" })],
	features: {
		"fighter_core-traits": feature("fighter_core-traits", "Core", { description: "|Primary Ability|Strength or Dexterity|\n|Skill Proficiencies|Choose 2: Athletics, Insight, or Perception|" }),
		fighter_style: feature("fighter_style", "Fighting Style"),
		soldier_asi: feature("soldier_asi", "Ability Scores", { featureType: "BACKGROUND_ASI", description: "Strength, Dexterity, Constitution" }),
	},
	spells: [],
	items: [],
	totals: { classes: 1, races: 1, backgrounds: 1 },
};

const mockFinish = jest.fn(async (..._args: unknown[]) => {});
const mockSave = jest.fn(async (..._args: unknown[]) => {});
const mockCreate = jest.fn(async (_state: unknown) => "draft-1");
let mockDraft: WizardState | null = null;

jest.mock("../../purchases/purchaseManager", () => ({ getCustomerInfo: jest.fn(async () => null) }));

jest.mock("../../data/builder", () => ({
	...jest.requireActual("../../data/builder"),
	loadBuilderContent: jest.fn(async () => mockContent),
	loadDraft: jest.fn(async () => mockDraft),
	createDraft: (s: unknown) => mockCreate(s),
	saveDraft: (id: string, s: unknown) => mockSave(id, s),
	finishDraft: (id: string, s: unknown, c: unknown) => mockFinish(id, s, c),
}));

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => []),
	deleteCharacter: jest.fn(async () => {}),
}));

const navigation = { goBack: jest.fn(), replace: jest.fn(), navigate: jest.fn() };

/**
 * Renders the builder without a popup host around it: the screen brings its
 * own, since on iOS it covers the app's (every dialog test here relies on it).
 *
 * @param params - Route params.
 * @returns The render result.
 */
function renderBuilder(params?: { characterId?: string }) {
	return render(
		<DragProvider>
			<CreateWizardScreen navigation={navigation as never} route={{ key: "b", name: "CreateWizard", params } as never} />
		</DragProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
	mockDraft = null;
});

afterEach(() => jest.useRealTimers());

it("walks the seven steps, saves the draft and creates the character", async () => {
	renderBuilder();
	await screen.findByTestId("builder-step-class");
	expect(screen.getByTestId("builder-next")).toBeDisabled();

	fireEvent.press(screen.getByTestId("builder-class-fighter"));
	expect(screen.getByText("d10 · Str or Dex")).toBeTruthy();
	expect(screen.getByTestId("builder-next")).toBeEnabled();
	await act(async () => {
		jest.advanceTimersByTime(500);
	});
	expect(mockCreate).toHaveBeenCalledTimes(1);

	fireEvent.press(screen.getByTestId("builder-next"));
	expect(screen.getByTestId("builder-step-background")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-background-soldier"));
	fireEvent.press(screen.getByTestId("builder-next"));
	fireEvent.press(screen.getByTestId("builder-species-dwarf"));
	fireEvent.press(screen.getByTestId("builder-next"));

	// Abilities: place the standard array by tapping a value, then an ability.
	expect(screen.getByTestId("builder-step-abilities")).toBeTruthy();
	(["STR", "DEX", "CON", "INT", "WIS", "CHA"] as const).forEach((a, i) => {
		fireEvent.press(screen.getByTestId(`builder-value-${i}`));
		fireEvent.press(screen.getByTestId(`builder-ability-${a}`));
	});
	expect(screen.getByTestId("builder-ability-STR-score").props.children).toBe(17);
	fireEvent.press(screen.getByTestId("builder-next"));

	expect(screen.getByTestId("builder-step-equipment")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-next"));

	// Details: the Fighting Style and two class skills.
	expect(screen.getByTestId("builder-step-details")).toBeTruthy();
	// Soldier already grants Athletics, so it isn't offered.
	expect(screen.queryByTestId("choice-fighter-skills-1-list-Athletics")).toBeNull();
	fireEvent.press(screen.getByTestId("choice-fighter-skills-1-list-Insight"));
	fireEvent.press(screen.getByTestId("choice-fighter-skills-1-list-Perception"));
	// Finishing the skills opens the next choice still to make.
	fireEvent.press(screen.getByTestId("choice-fighter-fightingStyle-1-list-defense"));
	fireEvent.press(screen.getByTestId("builder-next"));

	// Review: the name is the only thing left.
	expect(screen.getByTestId("builder-step-review")).toBeTruthy();
	expect(screen.getByText("Fighter 1 · Fighting Style")).toBeTruthy();
	expect(screen.getByText("Defense")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-create"));
	expect(await screen.findByTestId("builder-name-needed")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-name-needed-action-0"));
	fireEvent.changeText(screen.getByTestId("builder-name"), "Drake");
	expect(screen.getByTestId("builder-hint").props.children).toBe("Ready to create");
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	await waitFor(() => expect(mockFinish).toHaveBeenCalled());
	const finished = (mockFinish.mock.calls[0] as unknown[])[1] as WizardState;
	expect(finished).toMatchObject({ name: "Drake", classes: [{ classId: "fighter", level: 1 }], backgroundId: "soldier", raceId: "dwarf", skills: ["Insight", "Perception"] });
	expect(navigation.replace).toHaveBeenCalledWith("CharacterSheet", { characterId: "draft-1" });
});

it("flags what's missing on Review and jumps back with Edit", async () => {
	mockDraft = { ...initialWizardState(), step: 6, reached: 6, classes: [{ classId: "fighter", level: 1, subclassId: null }] };
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	expect(screen.getByText("⚠ Pick a background")).toBeTruthy();
	expect(screen.getByText("⚠ Choose 2 more")).toBeTruthy();
	expect(screen.getByTestId("builder-hint").props.children).toMatch(/things left: pick a background/);
	fireEvent.press(screen.getByTestId("builder-edit-background"));
	expect(screen.getByTestId("builder-step-background")).toBeTruthy();
	// Reached steps stay open from the progress bar.
	fireEvent.press(screen.getByTestId("builder-progress-6"));
	expect(screen.getByTestId("builder-step-review")).toBeTruthy();
});

it("asks whether to keep a draft on Cancel, and Discard deletes it", async () => {
	mockDraft = { ...initialWizardState(), classes: [{ classId: "fighter", level: 1, subclassId: null }] };
	useCharacterStore.setState({ deleteCharacter: jest.fn(async () => {}) });
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-class");
	fireEvent.press(screen.getByTestId("builder-cancel-button"));
	expect(await screen.findByTestId("builder-cancel")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-cancel-action-0"));
	});
	await waitFor(() => expect(useCharacterStore.getState().deleteCharacter).toHaveBeenCalledWith("draft-1", { onlyDraft: true }));
	expect(navigation.goBack).toHaveBeenCalled();
});

it("closes straight away on Cancel when nothing was picked", async () => {
	renderBuilder();
	await screen.findByTestId("builder-step-class");
	fireEvent.press(screen.getByTestId("builder-cancel-button"));
	expect(navigation.goBack).toHaveBeenCalled();
	expect(mockCreate).not.toHaveBeenCalled();
});

it("Save draft saves now and closes", async () => {
	renderBuilder();
	await screen.findByTestId("builder-step-class");
	fireEvent.press(screen.getByTestId("builder-class-fighter"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-save-draft"));
	});
	await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
	expect(mockCreate).toHaveBeenCalledTimes(1);
});

it("holds Next until each step's pick is made", () => {
	const s = initialWizardState();
	expect(stepReady(0, s, mockContent)).toBe(false);
	expect(stepReady(0, { ...s, classes: [{ classId: "fighter", level: 1, subclassId: null }] }, mockContent)).toBe(true);
	expect(stepReady(1, s, mockContent)).toBe(false);
	expect(stepReady(2, { ...s, raceId: "dwarf" }, mockContent)).toBe(true);
	expect(stepReady(3, { ...s, backgroundId: "soldier" }, mockContent)).toBe(false);
	expect(stepReady(4, s, mockContent)).toBe(true);
});

it("says why a list is empty when the sources are switched off", async () => {
	const { loadBuilderContent } = jest.requireMock("../../data/builder") as { loadBuilderContent: jest.Mock };
	loadBuilderContent.mockResolvedValueOnce({ ...mockContent, classes: [] });
	renderBuilder();
	expect(await screen.findByText(/No classes to show\..*Settings → Content sources/)).toBeTruthy();
});

it("stays open and says so when Save draft fails", async () => {
	mockCreate.mockRejectedValueOnce(new Error("disk full"));
	renderBuilder();
	await screen.findByTestId("builder-step-class");
	fireEvent.press(screen.getByTestId("builder-class-fighter"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-save-draft"));
	});
	expect(await screen.findByTestId("builder-save-error")).toBeTruthy();
	expect(navigation.goBack).not.toHaveBeenCalled();
});

it("checks the free tier's cap when a draft is finished", async () => {
	const { useEntitlementStore } = jest.requireActual("../../store/entitlementStore") as typeof import("../../store/entitlementStore");
	useEntitlementStore.setState({ purchaseState: { oneTime: [], subscription: null, proTrialActive: false } } as never);
	useCharacterStore.setState({ characters: ["a", "b", "c"].map((id) => ({ id, isDraft: false })) } as never);
	mockDraft = { ...initialWizardState(), step: 6, reached: 6, classes: [{ classId: "fighter", level: 1, subclassId: null }], name: "Drake" };
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	expect(await screen.findByTestId("builder-character-limit")).toBeTruthy();
	expect(mockFinish).not.toHaveBeenCalled();
	useCharacterStore.setState({ characters: [] } as never);
});

/** A draft ready to create, resumed on Review. */
const READY: WizardState = {
	...initialWizardState(),
	step: 6,
	reached: 6,
	classes: [{ classId: "fighter", level: 1, subclassId: null }],
	backgroundId: "soldier",
	raceId: "dwarf",
	name: "Drake",
};

it("locks the draft while the character is being created", async () => {
	let finish: () => void = () => undefined;
	mockFinish.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
	useCharacterStore.setState({ deleteCharacter: jest.fn(async () => {}) });
	mockDraft = READY;
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	expect(mockFinish).toHaveBeenCalledTimes(1);
	fireEvent.press(screen.getByTestId("builder-cancel-button"));
	expect(screen.queryByTestId("builder-cancel")).toBeNull();
	expect(screen.getByTestId("builder-save-draft")).toBeDisabled();
	fireEvent.changeText(screen.getByTestId("builder-name"), "Someone else");
	expect(screen.getByTestId("builder-name").props.value).toBe("Drake");
	await act(async () => finish());
	expect(navigation.replace).toHaveBeenCalledWith("CharacterSheet", { characterId: "draft-1" });
	expect(useCharacterStore.getState().deleteCharacter).not.toHaveBeenCalled();
});

it("says which step isn't finished and lets the draft be edited again", async () => {
	const { DraftIncomplete } = jest.requireActual("../../data/builder") as typeof import("../../data/builder");
	mockFinish.mockRejectedValueOnce(new DraftIncomplete(3));
	mockDraft = READY;
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	expect(await screen.findByText(/The Abilities step isn't finished/)).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-create-error-action-0"));
	fireEvent.press(screen.getByTestId("builder-progress-3"));
	expect(screen.getByTestId("builder-step-abilities")).toBeTruthy();
});

it("offers to try again when the builder can't load, without touching the draft", async () => {
	const { loadBuilderContent } = jest.requireMock("../../data/builder") as { loadBuilderContent: jest.Mock };
	loadBuilderContent.mockRejectedValueOnce(new Error("locked"));
	mockDraft = READY;
	renderBuilder({ characterId: "draft-1" });
	expect(await screen.findByTestId("builder-load-error")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-load-retry"));
	expect(await screen.findByTestId("builder-step-review")).toBeTruthy();
	expect(mockSave).not.toHaveBeenCalled();
});

it("previews the card Home will show: the highest-level class, the first on a tie", () => {
	const content = { ...mockContent, classes: [...mockContent.classes, { ...mockContent.classes[0], id: "wizard", name: "Wizard" }] };
	const draft = {
		...READY,
		classes: [
			{ classId: "fighter", level: 1, subclassId: null },
			{ classId: "wizard", level: 3, subclassId: null },
		],
	};
	expect(draftCardText(draft, content)).toMatchObject({ level: 4, primaryClassId: "wizard", typeLine: "Dwarf • Wizard", lines: ["Wizard 3", "No subclass yet", "+ Fighter 1"] });
	expect(draftCardText({ ...draft, classes: draft.classes.map((c) => ({ ...c, level: 2 })) }, content).primaryClassId).toBe("fighter");
});

it("asks about the draft on Cancel while its first save is still being written", async () => {
	let created: (id: string) => void = () => undefined;
	mockCreate.mockImplementationOnce(() => new Promise<string>((resolve) => (created = resolve)));
	useCharacterStore.setState({ deleteCharacter: jest.fn(async () => {}) });
	renderBuilder();
	await screen.findByTestId("builder-step-class");
	fireEvent.press(screen.getByTestId("builder-class-fighter"));
	await act(async () => {
		jest.advanceTimersByTime(500);
	});
	fireEvent.press(screen.getByTestId("builder-cancel-button"));
	expect(await screen.findByTestId("builder-cancel")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-cancel-action-0"));
		created("draft-9");
	});
	await waitFor(() => expect(useCharacterStore.getState().deleteCharacter).toHaveBeenCalledWith("draft-9", { onlyDraft: true }));
});

it("gives a background picked later its equipment without going back through Equipment", async () => {
	const { loadBuilderContent } = jest.requireMock("../../data/builder") as { loadBuilderContent: jest.Mock };
	const sage = { ...mockContent.backgrounds[0], id: "sage", name: "Sage", equipment: "Choose A or B: (A) Quarterstaff, 8 GP; or (B) 50 GP" };
	loadBuilderContent.mockResolvedValueOnce({ ...mockContent, backgrounds: [...mockContent.backgrounds, sage] });
	mockDraft = { ...READY, assigned: { STR: 0, DEX: 1, CON: 2, INT: 3, WIS: 4, CHA: 5 } };
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	fireEvent.press(screen.getByTestId("builder-progress-1"));
	fireEvent.press(screen.getByTestId("builder-background-sage"));
	fireEvent.press(screen.getByTestId("builder-progress-6"));
	expect(screen.getByText("Background package A")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	expect(mockFinish.mock.calls[0][1]).toMatchObject({ backgroundId: "sage", backgroundEquipment: "A" });
});

it("warns on Review about a multiclass without its 13s, and still creates it", async () => {
	const { loadBuilderContent } = jest.requireMock("../../data/builder") as { loadBuilderContent: jest.Mock };
	const wizard = { ...mockContent.classes[0], id: "wizard", name: "Wizard", hitDie: 6, progression: "[]" };
	loadBuilderContent.mockResolvedValueOnce({ ...mockContent, classes: [...mockContent.classes, wizard] });
	mockDraft = {
		...READY,
		classes: [...READY.classes, { classId: "wizard", level: 1, subclassId: null }],
		assigned: { STR: 0, DEX: 1, CON: 2, INT: 3, WIS: 4, CHA: 5 },
	};
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-review");
	expect(screen.getByText("⚠ Wizard needs Intelligence 13.")).toBeTruthy();
	expect(screen.getByTestId("builder-create")).toBeEnabled();
	await act(async () => {
		fireEvent.press(screen.getByTestId("builder-create"));
	});
	expect(mockFinish).toHaveBeenCalledTimes(1);
	expect(navigation.replace).toHaveBeenCalledWith("CharacterSheet", { characterId: "draft-1" });
});

/**
 * Opens a draft at Details, with the shared choice fixtures as content.
 *
 * @param classIds - The draft's classes.
 * @param level - The level each starts at.
 * @param extra - Other draft fields to set.
 * @returns Resolves when the step shows.
 */
async function openDetails(classIds: string[], level = 1, extra: Partial<WizardState> = {}): Promise<void> {
	const { loadBuilderContent } = jest.requireMock("../../data/builder") as { loadBuilderContent: jest.Mock };
	loadBuilderContent.mockResolvedValueOnce({ ...CHOICE_CONTENT, races: mockContent.races, backgrounds: mockContent.backgrounds, features: { ...CHOICE_CONTENT.features, ...mockContent.features } });
	mockDraft = { ...initialWizardState(), step: 5, reached: 6, classes: classIds.map((classId) => ({ classId, level, subclassId: null })), backgroundId: "soldier", raceId: "dwarf", ...extra };
	renderBuilder({ characterId: "draft-1" });
	await screen.findByTestId("builder-step-details");
}

it("fills a Wizard's spellbook, then prepares from it, and Review lists both", async () => {
	await openDetails(["wiz"]);
	for (const name of ["Alarm", "Burning Hands", "Detect Magic", "Mage Armor", "Magic Missile", "Shield"]) fireEvent.press(screen.getByTestId(`choice-wiz-spellbook-1-list-${name}`));
	// The finished spellbook closes and the prepared spells open, with only the book's spells.
	expect(screen.queryByTestId("choice-wiz-prepared-1-list-Sleep")).toBeNull();
	for (const name of ["Alarm", "Mage Armor", "Magic Missile", "Shield"]) fireEvent.press(screen.getByTestId(`choice-wiz-prepared-1-list-${name}`));
	fireEvent.press(screen.getByTestId("builder-next"));
	expect(screen.getByText("6 of 6 picked")).toBeTruthy();
	expect(screen.getByText("Alarm, Mage Armor, Magic Missile, Shield")).toBeTruthy();
});

it("keeps the spells of a Wizard draft saved before spellbooks had their own choice", async () => {
	await openDetails(["wiz"], 1, { choices: { "wiz:spells:1": { ids: ["Alarm", "Mage Armor", "Shield", "Sleep"] } } });
	fireEvent.press(screen.getByTestId("builder-next"));
	expect(screen.getByText("4 of 6 picked")).toBeTruthy();
	// Prepared too, as they were.
	expect(screen.getByText("Alarm, Mage Armor, Shield, Sleep")).toBeTruthy();
});

it("offers an added Rogue a skill whose earlier class pick no longer counts", async () => {
	await openDetails(["bard", "rogue"], 1, { skills: ["Insight"] });
	fireEvent.press(screen.getByTestId("builder-choice-rogue-multiclassSkill-1-header"));
	// The Bard here has no skill list, so the Insight left from another first class doesn't count.
	fireEvent.press(screen.getByTestId("choice-rogue-multiclassSkill-1-list-Insight"));
	expect(screen.getByTestId("choice-rogue-multiclassSkill-1")).toHaveTextContent(/1\/1 picked/);
});

it("asks an added Rogue for a skill", async () => {
	await openDetails(["fig", "rogue"]);
	fireEvent.press(screen.getByTestId("builder-choice-rogue-multiclassSkill-1-header"));
	fireEvent.press(screen.getByTestId("choice-rogue-multiclassSkill-1-list-Stealth"));
	fireEvent.press(screen.getByTestId("builder-next"));
	expect(screen.getByText("Rogue 1 · Multiclass skill")).toBeTruthy();
	expect(screen.getByText("Stealth")).toBeTruthy();
});

it("greys out a feat the draft doesn't qualify for, with the reason", async () => {
	// No scores are placed yet, so every ability counts as 8.
	await openDetails(["fig"], 4);
	fireEvent.press(screen.getByTestId("builder-choice-fig-asi-4-header"));
	fireEvent.press(screen.getByText("Take a feat"));
	expect(screen.getByLabelText("Grappler, Needs Strength or Dexterity 13")).toBeDisabled();
	expect(screen.getByTestId("choice-fig-asi-4-feats-alert")).toBeEnabled();
});
