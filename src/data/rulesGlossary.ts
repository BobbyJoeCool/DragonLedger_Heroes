/**
 * A short rules glossary bundled with the app, for the Compendium's Rules
 * category. Each entry summarizes a rule from the System Reference Document
 * 5.2 (SRD 5.2) by Wizards of the Coast, used under the Creative Commons
 * Attribution 4.0 license (credited in Settings → About). The entries count
 * as SRD content, so the SRD 5.2 source switch shows or hides them.
 */

import type { RuleEntry } from "../engine/compendium";

/** Source id the glossary is filed under (the SRD 5.2). */
const SOURCE = "srd2024";

/** The glossary, by topic. */
export const RULES_GLOSSARY: readonly RuleEntry[] = [
	// Actions
	{ id: "rule-action", sourceId: SOURCE, topic: "Actions", name: "Action", text: "On your turn you can take one action: Attack, Dash, Disengage, Dodge, Help, Hide, Influence, Magic, Ready, Search, Study or Utilize. Features can give you other options." },
	{ id: "rule-bonus-action", sourceId: SOURCE, topic: "Actions", name: "Bonus Action", text: "Some features and spells let you take a Bonus Action. You get one per turn, only when something gives you one to use, and you choose when to take it during your turn." },
	{ id: "rule-reaction", sourceId: SOURCE, topic: "Actions", name: "Reaction", text: "A Reaction is an instant response to a trigger, such as an Opportunity Attack. You have one, and once used it comes back at the start of your next turn." },
	{ id: "rule-attack", sourceId: SOURCE, topic: "Actions", name: "Attack", text: "Make one attack roll with a weapon or an Unarmed Strike. Features such as Extra Attack let you make more than one attack with this action." },
	{ id: "rule-dash", sourceId: SOURCE, topic: "Actions", name: "Dash", text: "Gain extra movement equal to your Speed for the rest of the turn, after any modifiers." },
	{ id: "rule-disengage", sourceId: SOURCE, topic: "Actions", name: "Disengage", text: "Your movement doesn't provoke Opportunity Attacks for the rest of the turn." },
	{ id: "rule-dodge", sourceId: SOURCE, topic: "Actions", name: "Dodge", text: "Until the start of your next turn, attack rolls against you have Disadvantage if you can see the attacker, and you make Dexterity saving throws with Advantage. You lose this if you are Incapacitated or your Speed is 0." },
	{ id: "rule-help", sourceId: SOURCE, topic: "Actions", name: "Help", text: "Help an ally with a task you're proficient in, giving Advantage on their next check for it, or distract an enemy within 5 feet so the next attack roll against it by someone else has Advantage." },
	{ id: "rule-hide", sourceId: SOURCE, topic: "Actions", name: "Hide", text: "While heavily obscured or behind three-quarters or total cover, and out of enemies' sight, make a DC 15 Dexterity (Stealth) check. On a success you have the Invisible condition until you make noise, attack, cast a spell with a Verbal component, or an enemy finds you." },
	{ id: "rule-ready", sourceId: SOURCE, topic: "Actions", name: "Ready", text: "Choose a trigger and an action (or a move) to take in response. When the trigger happens before your next turn, you can use your Reaction to do it. A readied spell must be held with Concentration." },
	{ id: "rule-opportunity-attack", sourceId: SOURCE, topic: "Actions", name: "Opportunity Attack", text: "When a creature you can see leaves your reach using its own movement, action, Bonus Action or Reaction, you can use your Reaction to make one melee attack against it just before it leaves. Being moved, such as by a shove, or teleporting doesn't provoke one." },
	// Combat
	{ id: "rule-initiative", sourceId: SOURCE, topic: "Combat", name: "Initiative", text: "At the start of combat everyone rolls a Dexterity check; turns go from highest to lowest for the whole fight." },
	{ id: "rule-advantage", sourceId: SOURCE, topic: "Combat", name: "Advantage and Disadvantage", text: "With Advantage roll two d20s and use the higher; with Disadvantage use the lower. If you have both, they cancel out and you roll one d20, however many sources there are." },
	{ id: "rule-critical-hit", sourceId: SOURCE, topic: "Combat", name: "Critical Hit", text: "A 20 on the d20 of an attack roll hits whatever the target's AC, and the attack's damage dice are rolled twice and added together, plus the usual modifiers." },
	{ id: "rule-cover", sourceId: SOURCE, topic: "Combat", name: "Cover", text: "Half cover gives +2 to AC and Dexterity saves; three-quarters cover gives +5. Total cover means you can't be targeted directly." },
	{ id: "rule-grappling", sourceId: SOURCE, topic: "Combat", name: "Grappling", text: "With an Unarmed Strike you can grapple a creature no more than one size larger: it makes a Strength or Dexterity save (its choice) against DC 8 + your Strength modifier + Proficiency Bonus, or gains the Grappled condition." },
	{ id: "rule-unarmed-strike", sourceId: SOURCE, topic: "Combat", name: "Unarmed Strike", text: "A punch, kick or similar blow. Choose Damage (1 + Strength modifier bludgeoning), Grapple or Shove; the last two call for a saving throw instead of an attack roll." },
	{ id: "rule-two-weapon", sourceId: SOURCE, topic: "Combat", name: "Light Weapons", text: "When you take the Attack action on your turn and attack with a Light weapon, you can make one extra attack as a Bonus Action with a different Light weapon. Don't add your ability modifier to that attack's damage unless it's negative." },
	{ id: "rule-death-saves", sourceId: SOURCE, topic: "Combat", name: "Death Saving Throws", text: "At 0 HP you roll a d20 at the start of each turn: 10 or higher is a success, lower is a failure. Three successes make you Stable; three failures and you die. A 20 restores 1 HP; a 1 counts as two failures. Taking damage counts as a failure, and a critical hit as two. Damage that leaves enough over to equal your HP maximum kills you outright." },
	{ id: "rule-temp-hp", sourceId: SOURCE, topic: "Combat", name: "Temporary Hit Points", text: "A buffer that is lost first when you take damage. They don't stack: when you gain more, keep either the new amount or what you have. They last until used up or until you finish a Long Rest." },
	// Exploration
	{ id: "rule-difficult-terrain", sourceId: SOURCE, topic: "Exploration", name: "Difficult Terrain", text: "Each foot of movement in Difficult Terrain costs 1 extra foot. Rubble, undergrowth, steep slopes and other creatures' spaces are common examples." },
	{ id: "rule-falling", sourceId: SOURCE, topic: "Exploration", name: "Falling", text: "A fall deals 1d6 bludgeoning damage per 10 feet, up to 20d6, and you land with the Prone condition unless you avoid the damage." },
	{ id: "rule-jumping", sourceId: SOURCE, topic: "Exploration", name: "Jumping", text: "With a 10-foot running start, a long jump covers feet equal to your Strength score and a high jump reaches 3 + your Strength modifier feet. Standing, each is halved." },
	{ id: "rule-vision", sourceId: SOURCE, topic: "Exploration", name: "Light and Vision", text: "In dim light (lightly obscured) Wisdom (Perception) checks that rely on sight have Disadvantage. Darkness is heavily obscured: you effectively have the Blinded condition. Darkvision lets you see in darkness as if it were dim light." },
	{ id: "rule-short-rest", sourceId: SOURCE, topic: "Exploration", name: "Short Rest", text: "A 1-hour break. You can spend Hit Point Dice to heal: roll each and add your Constitution modifier. Some features recharge." },
	{ id: "rule-long-rest", sourceId: SOURCE, topic: "Exploration", name: "Long Rest", text: "At least 8 hours, mostly sleeping. You regain all lost HP and spent Hit Point Dice, your Exhaustion level drops by 1, and features and spell slots that recharge on a Long Rest come back. You can benefit from one Long Rest per 24 hours." },
	{ id: "rule-travel-pace", sourceId: SOURCE, topic: "Exploration", name: "Travel Pace", text: "Fast pace covers 4 miles an hour (Disadvantage on Perception, Survival and Stealth checks), Normal 3 miles (Disadvantage on Stealth), and Slow 2 miles (Advantage on Perception and Survival)." },
	// Spellcasting
	{ id: "rule-concentration", sourceId: SOURCE, topic: "Spellcasting", name: "Concentration", text: "Some spells last only while you concentrate. Casting another Concentration spell ends the first. When you take damage, make a Constitution save (DC 10 or half the damage, whichever is higher, up to 30) or lose it. Being Incapacitated or dying ends it." },
	{ id: "rule-spell-slots", sourceId: SOURCE, topic: "Spellcasting", name: "Spell Slots", text: "Casting a leveled spell spends a slot of that level or higher. A higher slot can make the spell stronger. Slots come back on a Long Rest (Pact Magic slots on a Short or Long Rest)." },
	{ id: "rule-ritual", sourceId: SOURCE, topic: "Spellcasting", name: "Ritual Casting", text: "A spell with the Ritual tag can be cast without a spell slot by taking 10 minutes longer than its casting time. It must be prepared, unless a feature says otherwise." },
	{ id: "rule-components", sourceId: SOURCE, topic: "Spellcasting", name: "Spell Components", text: "Verbal (V) means speaking; Somatic (S) means a free hand to gesture; Material (M) needs the listed items or a spellcasting focus, unless the item has a cost or is consumed." },
	{ id: "rule-one-slot-per-turn", sourceId: SOURCE, topic: "Spellcasting", name: "One Spell Slot per Turn", text: "You can spend only one spell slot to cast a spell on a turn. Cantrips and spells cast without a slot don't count." },
	// General
	{ id: "rule-ability-checks", sourceId: SOURCE, topic: "General", name: "Ability Checks", text: "Roll a d20, add the ability modifier and your Proficiency Bonus if proficient, and compare to the DC. Typical DCs: very easy 5, easy 10, medium 15, hard 20, very hard 25, nearly impossible 30." },
	{ id: "rule-proficiency", sourceId: SOURCE, topic: "General", name: "Proficiency Bonus", text: "Added to attack rolls, checks and saves you're proficient in, and to your spell save DC. It starts at +2 and rises by 1 at levels 5, 9, 13 and 17." },
	{ id: "rule-exhaustion", sourceId: SOURCE, topic: "General", name: "Exhaustion", text: "Each Exhaustion level gives −2 to every d20 test and −5 feet of Speed. At level 6 you die. Finishing a Long Rest removes one level." },
	{ id: "rule-inspiration", sourceId: SOURCE, topic: "General", name: "Heroic Inspiration", text: "When you have Heroic Inspiration you can spend it to reroll any one die you just rolled, using the new roll. You can't have more than one." },
];
