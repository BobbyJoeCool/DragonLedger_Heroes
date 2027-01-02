# Dragon Ledger Heroes: UI Design Doc

Dec 18, 2026 · @Robert

## Overview

> Design images for every screen are in [designs/](designs/README.md). Each section below links its own, Parchment first, then Grimoire.

This doc specifies every screen of Dragon Ledger Heroes, a local-first, tablet-first D&D 5e (2024) character app that starts from Fight Club 5e and reworks it. Each screen below has a matching sketch on the [Dragon Ledger UI sketches](https://claude.ai/artifact/A81s7skVxS2hky7JHTSnHM) canvas, in both themes (board numbers are given in each section).

**Scope:** Home, the character sheet (5 panes), every popup, the Compendium and Settings tabs, the Character Builder, Level up, Import and empty states. Out of scope: DM mode, sync, accounts.

**Design principles**

- **Answer at a glance, details on demand.** Numbers sit on the sheet; how they are figured lives behind a long press.
- **Tap acts, long press explains.** One gesture vocabulary across every screen (see Interaction rules).
- **Rolls are one tap.** Anything rollable rolls on tap; options (advantage, crit) live behind long press.
- **The rules do the math.** Conditions, exhaustion, encumbrance, aura bonuses and crit rules apply automatically and say why.
- **Everything is undoable.** HP changes, rests and level-ups can be reversed from Roll history.
- **One sheet, any screen.** The same panes rearrange for tablet and phone.

## Platforms and pane layout

![Sheet tablet landscape](designs/parchment/02-sheet-tablet-landscape.webp)
*Sheet tablet landscape: [Parchment](designs/parchment/02-sheet-tablet-landscape.webp) · [Grimoire](designs/grimoire/02-sheet-tablet-landscape.webp)*

![Sheet tablet portrait](designs/parchment/03-sheet-tablet-portrait.webp)
*Sheet tablet portrait: [Parchment](designs/parchment/03-sheet-tablet-portrait.webp)*

![Sheet phone portrait](designs/parchment/04-sheet-phone-portrait.webp)
*Sheet phone portrait: [Parchment](designs/parchment/04-sheet-phone-portrait.webp)*

![Sheet phone landscape](designs/parchment/05-sheet-phone-landscape.webp)
*Sheet phone landscape: [Parchment](designs/parchment/05-sheet-phone-landscape.webp)*


The sheet is split into fixed panes; each pane shows one tab, and the player chooses which tab goes where. Sketches: boards 7–10.

| Device | Orientation | Panes | Default tabs |
| --- | --- | --- | --- |
| Tablet | Landscape | 3 | Character · Spells · Stats |
| Tablet | Portrait | 2 | Character · Stats |
| Phone | Portrait | 1 | Character |
| Phone | Landscape | 2 | Character · Stats |

Phones are locked to portrait (decided in Phase 9.4), so the phone landscape row and its design image are not used.

**Tabs:** Character, Stats, Spells, Inventory, Notes. There is ONE tab bar, at the bottom of the screen.

- Tap a pane to make it the active pane (accent outline and filled title bar).
- Tap a tab: it opens in the active pane.
- Drag a tab onto a pane: it opens there.
- Long press a tab: a picker asks which pane (Left / Middle / Right, with what each replaces).
- Small markers under each tab show which pane it is open in.
- Each character remembers its own pane layout (setting, on by default).
- Pane contents are fluid and shared by every layout; panes scroll independently.

## Themes and design tokens

Heroes ships two themes, taken from the Dragon Ledger Database App’s presets: **Parchment** (default) and **Grimoire**. Both share one component set; only the tokens change.

| Token | Parchment | Grimoire | Used for |
| --- | --- | --- | --- |
| Background | #E4D5A7 | #0A0A0A | Pane and page body |
| Card | #EDE5D0 | #161412 | Cards, weapon cards, rows |
| Surface | #F5F0E3 | #1E1B16 | Inputs, secondary buttons, text on accent |
| Accent / rule | #7A1E1E crimson | #D3A94E gold | Tabs, buttons, frames, dividers, active pane |
| Ink | #2A1B0F | #EDE6D6 | Body text |
| Muted | #6B5A3E | #8A8270 | Labels, hints |
| Border | #C9BD9F | #2E2A23 | Input and row borders |
| Display font | Almendra SC | Cinzel | Headings, labels, names |
| Body font | EB Garamond | EB Garamond | Everything else |
| Texture | Paper grain, 12% multiply | Dark vignette + faint gold glow | Over the page |

**App chrome** (header, tab bar, Home bars) is dark brown #24170D in Parchment and black in Grimoire, so the logo and name badge read the same in both.

**Colors that never change with theme:** HP bar green, hit dice bar blue, exhaustion green to red, coin metals (pp, gp, ep, sp, cp), the crimson level orb, and Home card frame colors.

**Shared components**

- **Sub-box:** 1.5 px accent border with a filled label tab on the top edge (Hit Points, Conditions, Money…).
- **Tapered divider:** accent rule under section headings.
- **Double frame:** weapon cards and dialogs.
- **Popup:** accent title bar with title + small caps subtitle + close, then body, then one primary and one secondary button.
- **Colorable frames:** stat and ability SVGs are masks filled with the accent color, so they follow the theme.
- **Pips:** filled = available or prepared; empty = used. Max 5 pips; larger pools use − / + and Set.
- **Badges/chips:** small rounded labels (ability, source, Oath, Resource, Worn, Attuned).

## Interaction rules

Every element follows the same gesture rules. Sketches: boards 11, 12.

| Gesture | What it does | If there is nothing to do |
| --- | --- | --- |
| Tap | Rolls, toggles, opens or uses the thing | Nothing happens |
| Long press | Explanation + where the number comes from, plus options (advantage, crit, settings) | Shows the explanation only |
| Drag | Moves tabs between panes, items into containers | — |

**Rolls**

- Tap any bonus (attack, skill, check, save, initiative) for a fast normal roll.
- Fast rolls apply the advantage and disadvantage that always counts, from features, items, active spells and conditions, and say why (setting, on by default).
- Advantage that depends on the situation is a button on the result, under the name of what gives it: “Against spells: Advantage”. Tap it: the second d20 joins the same roll, and Roll history changes with it. Tap it again: it’s taken back. Death saves and concentration checks count only what always applies.
- A save a condition makes fail is still rolled, and the result and Roll history say “Fails automatically: Paralyzed”. A concentration check that fails this way ends concentration.
- Dice from an active spell are rolled along: Bless adds its d4 to attack rolls and saving throws, Guidance to the chosen skill, Bane takes a d4 off, and Divine Favor adds 1d4 Radiant damage to weapons. The result and Roll history name the spell beside its die or its damage, and the roll options say it before the roll.
- Long press a to-hit or check for Roll / Roll with Advantage / Roll with Disadvantage. It lists the advantage that counts and the situations first.
- After a hit roll, the result offers **Roll damage** and **Roll crit**. A natural 20 highlights Roll crit.
- Long press damage for Roll damage / Roll crit.
- Crit damage follows the app setting: Roll dice twice (2024 default), Max dice + roll, or Roll once and double.

**Popups** open centered over the sheet, never inline. Every roll lands in Roll history.

**Undo:** HP changes, rests, level-ups and choices made later can be undone from Roll history (a level-up or a choice until the next long rest).

## Home screen

![Home](designs/parchment/01-home.webp)
*Home: [Parchment](designs/parchment/01-home.webp)*


Home shows each character as a trading card in a 4-across grid (tablet landscape) that scrolls vertically. Sketch: board 1b; extras on board 25.

**Top bar:** tabs Characters | Compendium | Settings (active tab underlined in accent). Search field and sort/filter on the Characters tab only.

**Character card (top to bottom)**

1. Frame in the character’s card color with a marble texture, bronze edge and gold corner flourishes. Primary-class badge on the top edge.
2. Name banner: black, white serif name, crimson level orb on the right. Names over 15 characters drop to 15 px and wrap to 2 lines; banner height is fixed.
3. Art area (about 55% of the card). No art: gold marble with a large primary-class badge.
4. Type line: black banner, “Race • Primary class”.
5. Text box (parchment): class + level, subclass, multiclass + level, tagline in italics.

**Card ⋮ menu:** Edit, Card color, Export as JSON, Import again (imported characters), Reorder, Delete.

**Card color picker:** live mini-card preview, 8 swatches (Crimson, Gold, Emerald, Sapphire, Amethyst, Silver, Oak, Obsidian), custom hex, Marble texture switch (on).

**Bottom bar:** wordmark logo left (no action) · large crimson **+ CREATE NEW** center · database connection pill right, only its dot on a phone (later: LAN status).

**Create New menu:** Character Builder, Import character, or Custom content… (asks what kind, then opens its form; see Custom entries). Import shows Dragon Ledger JSON, Fight Club 5e and Character Craft as badges; “More apps coming soon” is plain text, not a badge.

A new or imported card appears at the end of the grid with a short glow.

## Character sheet shell

The sheet is a header, an optional combat bar, the panes, and one bottom tab bar. Sketches: boards 7–10, 17, 18.

**Header (3 parts)**

- Left: Dragon Ledger logo + wordmark (emblem only on phone portrait). Tap: back to Home.
- Center: name badge = primary-class badge + character name + crimson level orb.
- Right: ☰ menu.

**☰ Sheet menu** slides in from the right, grouped:

| Group | Items |
| --- | --- |
| Rest | Short rest, Long rest |
| Play | In combat (switch), Dice roller, Roll history |
| Character | Level up, Choices to make (only while some are open or turned down, or an increase or feat can be taken back), Edit character, Export as JSON, Theme, Settings |

**Combat bar** (when In combat is on) sits under the header: round + “your turn” + initiative · Action / Bonus / Reaction chips (tap to mark used) · movement left (bar, −/+ 5 ft) · concentration chip with ✕ · **End turn** · Leave combat. End turn resets the three actions and movement and counts down timed conditions and active spells. A popup names the spells that ended.

**Dice button:** a floating crimson ⚂ button bottom right, above the tab bar, on every sheet screen.

## Character pane

![Pane character](designs/parchment/10-pane-character.webp)
*Pane character: [Parchment](designs/parchment/10-pane-character.webp) · [Grimoire](designs/grimoire/10-pane-character.webp)*

![Popups rolls hit dice](designs/parchment/20-popups-rolls-hit-dice.webp)
*Popups rolls hit dice: [Parchment](designs/parchment/20-popups-rolls-hit-dice.webp) · [Grimoire](designs/grimoire/20-popups-rolls-hit-dice.webp)*


The Character pane holds everything used turn to turn, in five boxes. Sketch: Pane: Character; popups on board 11.

**1. Hit Points**

- HP capsule (green, textured, rounded): “52 / 52”. Temp HP on the box’s top edge. Tap and long press: see HP section.
- Hit dice row: a d10 outline reading “6d10” sits left of the blue bar “6 / 6 left”. Tap the die: spend one hit die, roll it and add it plus Constitution to HP. Long press: choose how many. Mixed hit dice (multiclass) get one bar per die type.

**2. Conditions**

- Active conditions are badges. Tap: offer to remove. Long press: its card, with its rules and a switch for each effect. The switches are remembered for the next time the character has it. **+** opens the picker for a condition or a spell. A custom condition that was deleted from the Compendium stays, works as before, and its card says so, with **Put it back**.
- Spells that are active on the character are badges here too, with the time left: “Mage Armor · 8 h”. Tap: offer to end it. Long press: its card, with a switch for each effect. See Active spells in the Spells pane.
- Exhaustion: always-visible 6-segment capsule, green to red, no penalty text. Long press explains it; penalties apply automatically.

**3. Core stats** (3 × 2 colorable frames, value inside, name below)

| Stat | Frame | Tap |
| --- | --- | --- |
| Armor Class | Kite shield | Nothing |
| Initiative | Swords on round shield | Rolls initiative |
| Speed | Boot; the other speeds are under its name, with equal ones on one line, e.g. \[climb, swim 40 ft\] | Nothing |
| Passive Perception | Eye | Nothing |
| Passive Insight | Brain | Nothing |
| Inspiration | Star; dimmed when off | Toggles |

Long press any stat: explanation and calculation. Frame, box and number colors are theme tokens.

**Resistances, senses and attacks against you.** Short lines under the six stats: Resistances, Immunities, Vulnerabilities, Senses and Attacks against you, each only when the character has any ("Senses  Darkvision 60 ft", "Attacks against you  Disadvantage (Blur)"). When that doesn't always count, the line says so ("Disadvantage unless the attacker can see you"). Tap a line to see the feature, item, spell or condition that gives each one; tapping that opens it.

**Numbers from features.** Armor Class, maximum HP, Initiative, Speed and the ability scores include what the character's class, subclass, species, background and own features say in their rules text. A whole sentence has to match one of these, so custom content gets the same numbers by using them (N and M are numbers):

| Changes | Wording |
| --- | --- |
| Armor Class | While you aren't wearing any armor, your base Armor Class equals N plus your Dexterity and Constitution modifiers. *("armor or wielding a Shield" stops it with a shield too; any abilities work)* |
| Armor Class | While you're wearing armor, you gain a +N bonus to Armor Class. |
| Maximum HP | Your Hit Point maximum increases by N, and it increases by M again whenever you gain a level. *("a Sorcerer level" counts that class only)* |
| Maximum HP | Your Hit Point maximum increases by an amount equal to twice your character level. |
| Initiative | When you roll Initiative, you can add your Proficiency Bonus to the roll. |
| Initiative | You gain a +N bonus to Initiative. |
| Speed | Your speed increases by N feet while you aren't wearing armor. *(or "armor or wielding a Shield", or "Heavy armor"; without a condition it has to be the first sentence)* |
| Other speeds | You have a Climb Speed and a Swim Speed equal to your Speed. *(any of climb, swim, fly and burrow, alone or together)* |
| Ability scores | Your Strength and Constitution scores increase by N, to a maximum of M. *(any abilities; the maximum has to be there. It counts after every other bonus)* |

**Numbers from items.** Items work the same way, from their own text. An effect counts while the item is worn or held, and attuned when it needs attunement. "On your person" only needs attunement, not wearing. All the wordings above work, and these:

| Changes | Wording |
| --- | --- |
| Armor Class, saving throws, ability checks, Initiative, spell attack rolls, a skill | You gain a +N bonus to Armor Class and saving throws while you wear this cloak. *(one or several; a skill as "Dexterity (Stealth) checks")* |
| Armor Class without armor | While wearing these bracers, you gain a +N bonus to Armor Class if you are wearing no armor and using no Shield. |
| That weapon's attack and damage | You gain a +N bonus to attack rolls and damage rolls made with this magic weapon. |
| The same, or armor's Armor Class | You have a bonus to Armor Class determined by its rarity. *(the number comes from the name: "Chain Mail (+1)")* |
| An ability score | Your Strength is N while you wear these gauntlets. *(only when it's lower)* |
| An ability score | Your Constitution increases by N, to a maximum of M. |
| Speed | Your Speed becomes N feet unless your Speed is higher. |
| Other speeds | You have a Swim Speed of N feet while wearing this ring. |
| Maximum HP | Your Hit Point maximum increases by N for each level you have attained. |
| Spell save DC and attack | Your spell save DC and spell attack bonus each increase by N. |

These work for features and items:

| Changes | Wording |
| --- | --- |
| Senses | You have Darkvision with a range of N feet. |
| Resistances, immunities | You have Resistance to Poison damage. |
| Advantage on rolls | You have Advantage on Dexterity saving throws. *(or Disadvantage; attack rolls, ability checks, one skill or ability, saving throws, Initiative, D20 Tests)* |
| Advantage in a situation | You have Advantage on saving throws against spells. *(a button on the roll)* |
| Attacks against the character | Attack rolls against you have Disadvantage. |

What has to be turned on, lasts for a time or needs a choice (a Ring of Resistance's damage type) stays text. Two of the same item count once; one that's switched off leaves it to the other. A condition the app can't check ("while you wear this cloak and are in dim light") keeps the whole sentence as text. The sentences are kept in `src/engine/itemEffects.ts`.

**Numbers from active spells.** A spell counts while it's active on the character, read from its own text. Only sentences about the target count ("you" for a spell with a range of Self), and a sentence that starts with a condition ("While in this cloud form") doesn't. The wordings above work, and these:

| Changes | Wording |
| --- | --- |
| Armor Class | The target's base AC becomes N plus its Dexterity modifier. *(without armor)* |
| Armor Class | The target has an Armor Class of N if its AC is lower than that. |
| Armor Class, saving throws, one ability's saves | It gains a +N bonus to Armor Class. It takes a −N penalty to AC and Dexterity saving throws. |
| Speed | The target's Speed is doubled. *(or halved; the other speeds change by as many feet)* |
| Other speeds | The target gains a Fly Speed of N feet. |
| Maximum HP | Each target's Hit Point maximum and current Hit Points increase by N. *(more from a higher slot)* |
| Attack rolls, saving throws, checks | The target adds 1d4 to the attack roll or save. *(or subtracts; rolled with the d20)* |
| Weapon damage | Your attacks with weapons deal an extra 1d4 Radiant damage. |
| A chosen weapon's attack and damage | That weapon becomes a magic weapon with a +N bonus to attack rolls and damage rolls. |
| Resistances | The creature has Resistance to one damage type of your choice. |

The same spell twice counts once: the strongest casting that isn't switched off. That's also so when another skill, ability or damage type was picked for it; then the latest of two that are as strong counts. Magic Weapon counts once for each weapon. A spell that gives Advantage with a chosen ability (Enhance Ability, Hex) asks for it. A changed size, and options to choose from (Alter Self), stay text. The sentences are kept in `src/engine/spellEffects.ts`, and those about Advantage in `src/engine/advantageText.ts`.

**Numbers from conditions.** A condition counts while the character has it, read from its own text, in the same way: Advantage and Disadvantage, attacks against the character, a Speed of 0, Resistance to all damage, and saves that fail. A condition that brings another one (Paralyzed brings Incapacitated) counts both, and what two conditions bring counts once. Without the condition's text, the app uses a short version of the 2024 rules. Exhaustion isn't read: its capsule counts it, by level. A custom condition works the same: the sheet reads its text, and “You have the Incapacitated condition” ends concentration too. The sentences are kept in `src/engine/conditionEffects.ts`.

**Where a number comes from.** The breakdown behind a long press has a line per feature, by name, and says which class, background or feature gives a proficiency, or that it was set by hand. A line with › opens its source: a feature shows its effects, each with a switch, plus one for the **Whole feature** when it has several; an item shows its item actions (Take off, End attunement, Effects); an active spell shows its card with its switches and **End spell**; a condition shows its card with its switches. **Effects** has the same switches for an item, one for the **Whole item**, and says when they don't count because the item isn't worn or attuned. The switches belong to that one item on that character. An effect switched off doesn't count for this character, and the feature stays on the sheet. The switches are only on the source, never in the breakdown.

**Set by hand.** Any number can be set by the player: ability scores, checks, saves, skills, tools, passive scores, proficiency bonus, Armor Class, Initiative, speeds, a weapon's attack and damage modifiers, spell save DC and attack, prepared spells, spell slots, hit dice, carrying capacity, the drag limit and the attunement limit. Its breakdown (long press) ends with a **Set by hand** button that opens a popup with the number, **Set** and **Clear**. A number set by hand has a small ✎ on the sheet. Its breakdown keeps every line, adds a "Set by hand" line for the difference, and says what the number would be.

The number stays the same until it's cleared, through level-ups too. Numbers that use it follow it: a Strength set by hand changes Athletics, and a Constitution set by hand changes maximum HP. Each change is in Roll history and can be undone. A roll set by hand is the final number: Exhaustion doesn’t come off it again. Lowering a number of spell slots keeps the used ones in mind, so clearing it doesn’t give them back. A drag limit below the carrying capacity counts as the capacity too. Maximum HP keeps its own Set and Clear in its breakdown. For spell slots, long press the spell level's title; for the attunement limit, the count in Equipment.

A feature the character has twice (imported, and from the matched class) counts once. Scores imported from another app already have everything in them, so Import takes these increases off the saved scores and the sheet shows the file's numbers. The sentences are kept in `src/engine/featureText.ts`.

**4. Resources:** class, species and custom pools. Up to 5 uses = pips (with Short rest / Long rest label). Bigger pools (Lay on Hands) = − value + and **Set** for manual entry.

**5. Attacks:** each weapon set is its own card: set name, weapon, properties and mastery, a HIT tile and a DAMAGE tile. The equipped set is first; any number of other sets follow, dimmed. Tapping a dimmed set opens an “Equip \[set name\]?” popup. Sets are named and built in Inventory. Proficiency bonus is not on this pane (it is on Stats).

## Stats pane

![Pane stats](designs/parchment/11-pane-stats.webp)
*Pane stats: [Parchment](designs/parchment/11-pane-stats.webp) · [Grimoire](designs/grimoire/11-pane-stats.webp)*

![Popups skills](designs/parchment/21-popups-skills.webp)
*Popups skills: [Parchment](designs/parchment/21-popups-skills.webp) · [Grimoire](designs/grimoire/21-popups-skills.webp)*


The Stats pane holds proficiency, the six abilities and every check. Sketch: Pane: Stats; popups on board 12.

**Proficiency Bonus** sits at the top in a double-framed bar. Long press: how it is figured.

**Abilities:** six colorable ability frames, 3 across. Name above the frame, score large inside, and a split capsule under the score: ability check modifier on the left, saving throw on the right. A proficient save fills its half with the accent. Long press a score: its starting value and what each feature adds. A small drawn key under the grid reads MOD | SAV with “tap a side to roll”.

**Skill row anatomy (left to right)**

1. Bonus inside a d20 outline. Tap: fast roll. Long press: breakdown + Roll / Advantage / Disadvantage.
2. Name on a parchment banner with a small rolled-scroll curl. Tap: what the skill is used for. Long press: skill settings.
3. Ability badge (STR, DEX…). A filled badge means the ability was changed from the default.
4. Proficiency pip: half moon = half, full moon = proficient, star = expertise, blank = none.

**Skill settings (long press the name):** proficiency None / Half / Proficient / Expertise; ability chips. Changing the ability asks **Add a copy** or **Move it**, so (STR) Intimidation and (CHA) Intimidation can both exist.

**Order:** alphabetical by default; an A–Z | By ability switch sits in the Skills header and in Settings.

**Tools:** tools the character has in Inventory, same rows, with a default ability that can be changed.

**Custom skills:** same rows; **+ Add custom skill** asks name, ability, proficiency and description.

## Spells pane

![Pane spells](designs/parchment/12-pane-spells.webp)
*Pane spells: [Parchment](designs/parchment/12-pane-spells.webp) · [Grimoire](designs/grimoire/12-pane-spells.webp)*

![Spellbook views](designs/parchment/22-spellbook-views.webp)
*Spellbook views: [Parchment](designs/parchment/22-spellbook-views.webp) · [Grimoire](designs/grimoire/22-spellbook-views.webp)*


The Spellbook groups spells by where they come from, each source with its own sticky header. Sketch: Pane: Spells; states on board 13.

**Top controls:** title + **+** (Add spell picker); view switch **By source | All together**; filter **All | Prepared | Known**.

**Sources:** class (subclass spells merge into their class with an **Oath**-style badge), species, then each feat on its own. Each source header shows name + kind (CLASS, SPECIES, FEAT) and chips: casting ability, Save DC, Attack bonus, and for prepared casters **Prepared n / max**. Headers are sticky; the next source’s header pushes the previous one off.

**Inside a source:** spell levels with slot pips on the level line (“Paladin slots” for subclass spells; “1 free cast per long rest” for species and feat spells, when every spell on the line has the same number). A spell cast with another ability than its header says shows its own numbers on its row (“CHA DC 13, +5”); that only happens on characters imported before feats had their own source. Unprepared spells beyond the first few collapse into “+ 12 more 1st-level Paladin spells”.

**Spell row:** state icon · name + school and components · C (concentration) / R (ritual) tags · source badge (All together view) · use pips for limited casts (under the spell’s name, each with its feature’s, when a row has several).

| State icon | Meaning | Tap | Long press |
| --- | --- | --- | --- |
| Empty circle | Not prepared | Prepare (blocked at the limit with a “6 of 6 prepared” note) | Make always prepared |
| Filled circle | Prepared, counts toward the limit | Unprepare | Make always prepared |
| Star | Always prepared, doesn’t count | — | Back to circle |

Spells granted by features (Divine Smite, Find Steed, subclass spells) arrive as stars automatically. Tap a spell name for its detail card.

**Spells picked for a feature** (Magical Discoveries) are stars too, with the feature’s name on their card. A long press opens the card instead of dropping the star. **Swap** on the card replaces the spell at any time: the list starts on the feature’s own spell lists, at levels the class can cast, and **All spells** goes past both. **Remove** is in the Swap window. Spells the class always has can’t be swapped in. When a class feature gives the picked spell as well, the card names both.

**Casting:** Cast on the detail card lists every way to cast the spell. Each feature that gives free casts of it has its own line with its name and what’s left (“Free cast · Favored Enemy (2 left)”, “Free cast · Fey Touched (1 left)”), whichever source the spell was opened from and even when the class’s own copy isn’t prepared, and only the chosen one is spent. Free casts saved without a name show the class or species instead.

**Active spells:** any spell that lasts can be active on the character, also when it changes no numbers.

- **Casting:** the Cast popup has an **On me** switch for a spell that lasts. It starts on for a range of Self and off for the rest.
- **From someone else:** **+** in the Conditions box, then Spell: search and tap. It asks for the slot level only when that matters, and who cast it only when the character is concentrating on that spell and it isn’t on them yet.
- **A choice** (Protection from Energy's damage type, Guidance's skill, Magic Weapon's weapon, from the nonmagical ones) is picked when the spell starts, and the badge shows it: “Protection from Energy (Fire)”. A character without a nonmagical weapon is told so, and can only cast Magic Weapon on someone else's.
- **Time:** End turn counts rounds and minutes (a minute is 10 rounds). A Short rest takes an hour off and a Long rest eight, and both list the spells that end. A spell without a set time stays until it's ended.
- **Concentration:** a spell the character concentrates on shows on the concentration chip, with its time, instead of on a badge of its own. Losing concentration ends it, and ending it drops concentration. Someone else's concentration isn't known, so the player ends that spell.
- **The same spell twice:** each casting has its own badge, card, switches and time. The strongest one counts, and the card of the other says so.
- **Hit points:** Aid raises current HP with the maximum. When it ends, the maximum comes down and current HP only drops if it’s above that, however it ended.
- Starting and ending a spell are in Roll history and can be undone, also when End turn ended it. Undo leaves the other spells and their time as they are.

**All together view:** one list by spell level, each spell with a source badge; a pinned bar on top holds one stats line per source, with the same chips as the source headers: a long press shows where a number comes from and sets it by hand. **Pact** beside a Warlock’s slots does the same for how many there are.

**Filters:** Prepared = prepared + always prepared. Known = spells learned or added (Wizard spellbook, Sorcerer/Bard known list); for Cleric/Paladin, All is the full class list.

## Inventory pane

![Pane inventory](designs/parchment/13-pane-inventory.webp)
*Pane inventory: [Parchment](designs/parchment/13-pane-inventory.webp) · [Grimoire](designs/grimoire/13-pane-inventory.webp)*

![Popups inventory](designs/parchment/23-popups-inventory.webp)
*Popups inventory: [Parchment](designs/parchment/23-popups-inventory.webp) · [Grimoire](designs/grimoire/23-popups-inventory.webp)*


The Inventory pane runs money, load, equipment, containers and loose items, in that order. Sketch: Pane: Inventory; popups on board 14.

**1. Money:** coins PP, GP, (EP), SP, CP as metal-colored discs with counts, an “≈ 67.38 gp in all” total, and **− Spend** / **+ Add**. Tapping a coin or a button opens Add/Spend: Add | Spend switch, a field per coin, a preview of change made and the purse after, an optional note. Every add or spend goes to a money log. Coin rules live in Settings (see Settings).

**2. Carrying (2024 rules):** “146 / 270 lb” and a status chip. The bar runs to the drag/lift limit (Str × 30 = 540 lb) with a mark at capacity (Str × 15 = 270 lb); the part past capacity is hatched. **Over-capacity rule** switch: on = a load over capacity counts as dragging, Speed drops to 5 ft automatically and adding past 540 lb is blocked; off = information only. Long press the bar for the rules.

**3. Equipment**

- Worn: armor and worn items with WORN / ✦ ATTUNED chips; “Attunement 1 / 3”.
- Weapon sets: named cards; the equipped set is solid with EQUIPPED, others dimmed with “tap to equip”. **+** adds a set. Edit a set: name, main hand, off hand, delete.

**4. Containers:** each folds open/closed and has a weight bar (“32 / 30 lb”, red when over). Bag of Holding notes its own 15 lb and that contents don’t count. **+ Add container**.

**5. Inventory:** search + **+ Add item**; rows of quantity pill, name + type line, weight. Tap: item detail (description, weight, value, location, quantity stepper, and an action button for usable items, e.g. “Drink: roll 2d4 + 2” heals straight to HP). Long press: Wear/equip, Move to…, Split stack, Attune, Edit, Sell (half price), Delete. Items can be dragged onto containers.

## Notes pane

![Pane notes](designs/parchment/14-pane-notes.webp)
*Pane notes: [Parchment](designs/parchment/14-pane-notes.webp) · [Grimoire](designs/grimoire/14-pane-notes.webp)*

![Popups notes](designs/parchment/24-popups-notes.webp)
*Popups notes: [Parchment](designs/parchment/24-popups-notes.webp) · [Grimoire](designs/grimoire/24-popups-notes.webp)*


The Notes pane holds features, proficiencies, character details and a journal. Sketch: Pane: Notes; popups on board 15.

**1. Features & Traits:** grouped by source under sticky accent headers (class with subclass merged and **Oath** badges; species; background & feats). Each row: level gained (L1…L20), name, one-line summary, Resource chip when it has uses, chevron.

- Tap: expands in place with full text. Features with uses show the same pips as Resources, and spending here spends there.
- Long press: Pin to top, Edit text (saved as the character’s own version), Track uses, Effects (switch them off or on; only on a feature that changes a number), Restore rules text, Hide. A chip marks a feature with **Effects off** or **Some effects off**.
- **+ Add custom feature:** name, source, has uses (per long/short rest), description. Custom features get their own group.

**2. Proficiencies & Languages:** armor, weapons, tools, languages.

**3. Character:** background, alignment, age, height · weight, eyes · hair · skin, faith (edit inline). Cards for Personality, Ideals, Bonds, Flaws, then Appearance and Backstory; tapping opens an editor with suggestions from the background.

**4. Journal:** search, **+ New note**, tag filters (Session, NPC, Quest, Loot, Place, custom). Pinned notes on top, then newest first. A new note fills in date and session number. Notes open in the pane on tablet and full screen on phone; long press to pin, retag or delete.

## HP, rests, combat and dice

![Hp death saves rests](designs/parchment/30-hp-death-saves-rests.webp)
*Hp death saves rests: [Parchment](designs/parchment/30-hp-death-saves-rests.webp) · [Grimoire](designs/grimoire/30-hp-death-saves-rests.webp)*

![Combat dice history](designs/parchment/31-combat-dice-history.webp)
*Combat dice history: [Parchment](designs/parchment/31-combat-dice-history.webp) · [Grimoire](designs/grimoire/31-combat-dice-history.webp)*


These popups and modes cover health, recovery and turn-by-turn play. Sketches: boards 11, 17, 18.

| Trigger | Screen | Contents |
| --- | --- | --- |
| Tap HP bar | Hit points | Damage \| Heal \| Temp HP; amount with −/+ and 1 / 5 / 10 / Max; damage type (applies resistances); preview “52 → 40”; Apply |
| Long press HP bar | Hit point maximum | Max HP breakdown, recent HP changes, Set max override |
| HP reaches 0 | Death saves (replaces the HP box) | 3 successes, 3 failures, Roll death save; Unconscious added automatically |
| Long press hit die | Spend hit dice | Count stepper, “Rolls 2d10 + 4”, Roll & heal, then a result card |
| ☰ → Short rest | Short rest | Hit dice stepper, HP preview, list of short-rest resets and active spells |
| ☰ → Long rest | Long rest | Before → after for HP, hit dice (all back), slots, resources, exhaustion −1, temp HP, active spells; Interrupted rest switch |
| ⚂ button | Dice roller | Expression, die buttons d4–d100 with counts, modifier, Normal/Advantage/Disadvantage, Save as preset, Roll |
| ☰ → Roll history | Roll history | Every roll with dice, filter chips (Attacks, Damage, Saves, Checks, HP), Undo last change (HP, rests, casts, numbers set by hand…), Undo level up, Undo last choice |
| Damage while concentrating | Concentration check | DC (10 or half the damage), bonus breakdown, Roll save / Drop concentration |

**HP rules shown in the UI:** damage comes off Temp HP first; healing stops at max; Temp HP replaces, never stacks; a natural 20 on a death save returns 1 HP; damage at 0 HP adds a failure (a crit adds two).

## Pickers and Compendium

![Pickers](designs/parchment/32-pickers.webp)
*Pickers: [Parchment](designs/parchment/32-pickers.webp) · [Grimoire](designs/grimoire/32-pickers.webp)*

![Compendium](designs/parchment/33-compendium.webp)
*Compendium: [Parchment](designs/parchment/33-compendium.webp) · [Grimoire](designs/grimoire/33-compendium.webp)*


All “add” flows use pickers that share one detail card with the Compendium. Sketches: boards 19, 20.

**Pickers**

- **Conditions and active spells:** Condition | Spell on top. Spells: search over every spell that lasts, then its choice and slot level when they matter. Conditions: 2-column grid of the 14 conditions, active ones filled with ✓; Exhaustion −/+; Lasts (until removed, a number of rounds counted down by End turn, until end of next turn). Lists every downloaded condition, also when its source is switched off in Settings, and the player’s own.
- **Add spell:** search; chips for the source’s list vs All classes, level, Ritual, Concentration; rows with + Add or ✓ Known (also for a spell the class or subclass always has prepared); Add to (source). Off-list spells get a small badge.
- **Add item:** search; category chips (Weapons, Armor, Gear, Tools, Magic, Packs); rows with weight and cost; Into (container) and Qty; Pay for it switch; + Custom item. Packs unpack into their items.
- **Detail card:** stat lines (casting time, range, components, duration), text, then Back / + Add to \[source\].

**Compendium tab (tablet landscape, 3 columns)**

1. Categories with counts: Spells, Classes, Species, Backgrounds, Feats, Equipment, Magic items, Monsters, Conditions, Rules; below, Sources check boxes (SRD 5.2, Open5e, Homebrew, Legacy 2014).
2. List: search, filter chips, rows with level/type chip; the selected row is highlighted.
3. Entry: title in the display font, tapered dividers, stat lines, text, class chips, source chip, ☆ Bookmark and **Add to \[character\] ▾**. A spell the class already has, added or always prepared through a feature, isn’t added again; the message says so.

Monster entries read like a stat block, and their attack lines can be tapped to roll. Bookmarks and recently viewed show when nothing is searched. Portrait shows list + entry; phone shows one at a time.

**Custom entries**

The player's own entries are listed with the SRD's, with the source chip Homebrew. Works today for conditions; each later step of Phase 10 adds its kinds.

- **+ New** beside the search field opens a blank form, in every category that has one.
- **Copy** is on every entry, the SRD's too, and opens the form with its text. **Edit** and **Delete** are only on the player's own.
- **Form:** a page with the kind's fields, Cancel and Save. Nothing is saved before Save, leaving with changes asks first, and the fields are locked while it saves. A new entry opens in the Compendium.
- **Edit** reaches every character who has the entry. Effects a player switched off stay off. Current HP comes down when the edit lowers their maximum, and concentration ends when they're now Incapacitated.
- **Delete** asks first and names the characters who have it. They keep it, also when another entry of theirs brings it by name: it's hidden from the Compendium and every picker, and can be put back from their sheet. An entry nobody has is removed, and so is a hidden one once the last character loses it (when the app next starts).
- **Pickers** add “· Homebrew” to the name, so the player's own Poisoned can be told from the rules'.
- **Export as JSON** takes along the entries the character has. Import adds the ones this device doesn't have; one it has already keeps this device's text, and one that was deleted stays hidden.

## Settings

![Settings](designs/parchment/34-settings.webp)
*Settings: [Parchment](designs/parchment/34-settings.webp) · [Grimoire](designs/grimoire/34-settings.webp)*


Settings is one scrolling page with a section list on the left that jumps to each group. Sketch: board 21.

| Section | Setting | Options | Default |
| --- | --- | --- | --- |
| Appearance | Theme | Parchment / Grimoire (preview tiles) | Parchment |
| Appearance | Match the device | Parchment by day, Grimoire by night | Off |
| Appearance | Larger text | On / Off | Off |
| Rules | Rules version | 2024 / 2014 | 2024 |
| Rolling | Critical hits | Roll dice twice / Max dice + roll / Roll once and double | Roll dice twice |
| Rolling | Fast rolls use automatic advantage | On / Off | On |
| Rolling | Dice animation | On / Off | On |
| Sheet | Skill order | Alphabetical / By ability | Alphabetical |
| Sheet | Remember panes per character | On / Off | On |
| Sheet | Haptics on long press | On / Off | On |
| Money | Coin handling | Lowest coins / Keep coins | Lowest coins |
| Money | Use platinum | On / Off | On |
| Money | Use electrum | On / Off | Off |
| Money | Track coin weight (50 coins = 1 lb) | On / Off | Off |
| Carrying | Over-capacity rule | On / Off | On |
| Content sources | SRD 5.2, Open5e, Homebrew, Legacy 2014 | On / Off each | Legacy off, others on |
| Content sources | How to write your own | Opens the custom content help page | — |
| Backup & data | Export all, Import, Back up now | Buttons + last backup time and database status | — |
| About | Version and content license | — | — |

**Lowest coins** converts the purse to the fewest coins after every add or spend, using only coins that are turned on. **Keep coins** keeps exactly the coins entered. A coin turned off disappears from the Money box and any held coins of that type are converted. Money and Carrying settings appear only here, not on the sheet (the Over-capacity switch is also on the Carrying box).

## Builder, Level up and Import

![Character builder](designs/parchment/35-character-builder.webp)
*Character builder: [Parchment](designs/parchment/35-character-builder.webp) · [Grimoire](designs/grimoire/35-character-builder.webp)*

![Level up](designs/parchment/36-level-up.webp)
*Level up: [Parchment](designs/parchment/36-level-up.webp) · [Grimoire](designs/grimoire/36-level-up.webp)*

![Import](designs/parchment/37-import.webp)
*Import: [Parchment](designs/parchment/37-import.webp) · [Grimoire](designs/grimoire/37-import.webp)*


All three are step-by-step flows with Back / Next and a draft saved automatically. Sketches: boards 22, 23, 24.

**Character Builder** (full screen; top bar ✕ Cancel · New character · Save draft; a labeled progress bar; any finished step can be reopened without losing later steps)

1. **Class:** 4-column tile grid (badge, name, hit die, primary ability) + side panel: description, hit die, saves, armor, starting level (1–20), subclass (level 3+), + Add another class.
2. **Background:** card grid + detail (skills, tool, origin feat, ability bonuses offered).
3. **Species:** card grid + detail (traits, size, speed).
4. **Abilities:** tabs Standard array / Point buy / Roll 4d6 / Manual. Six colorable ability frames show final score and modifier, with base + bonus underneath; array values are dragged onto abilities. Background bonus: +2 / +1 or +1 / +1 / +1.
5. **Equipment:** starting package or gold. Text written as several choices (Fight Club’s “(a) … or (b) …” lines) shows each choice on its own. Where the text fits several items (Holy Symbol, “any simple weapon”), a button under the picked package opens a popup list to choose one. A tool tied to a proficiency gives both, and is still asked for with the gold option. Review flags items not chosen with ⚠. See [CUSTOM_CONTENT.md](CUSTOM_CONTENT.md) for the wording.
6. **Details:** class skills, class tools (a Bard’s three instruments), level-based choices (ASI or feat, Fighting Style, Weapon Mastery, spells), name, alignment, appearance. A chosen subclass’s features add theirs under their own name (Additional Fighting Style, Bonus Proficiencies, Magical Discoveries, Evocation Savant), and a Bard, Ranger or Rogue added to another class brings one Multiclass skill; a Bard also brings one Musical Instrument. A feat whose requirements aren’t met is greyed out with the reason (“Needs Strength or Dexterity 13”); requirements the app can’t read are only shown. A Wizard has two choices: **Spellbook** (6 spells at level 1, 2 more each level) and **Prepared spells**, picked from the spellbook. Cantrips and spells have a search box and a **Spell list** button, which opens a popup with every class’s list and All spells. A class starts on its own list; without one, on the class with the closest name (“Warlock” for “Warlock 2024”), else on All spells. The pick is remembered per class for that character. Spell levels stay limited to what the class can cast.
7. **Review:** live Home card preview with card color swatches and Add art; summary rows with Edit links; missing choices flagged ⚠, with a note that class choices can also be made later; Create character.

**Level up** (☰ → Level up)

1. Class: this class or another (multiclass checks the 13+ requirement). Hit points: fixed value or roll; preview of the new max.
2. What’s new: features, slots, spellbook spells and prepared-spell count at the new level.
3. Choices, only when the level has any (subclass, ASI or feat, Fighting Style, new spells). They work as in the builder: spells start on the list picked last time, and a subclass picked here shows its own choices right below. A Wizard’s Prepared spells lists the unprepared spells in the spellbook, old and new, and stops at the prepared limit of the new level (or the one set by hand); what doesn’t fit is left for later. Next always works: anything not picked is left for later.
4. Summary before → after, with what’s left for later, then Level up. Undoable until the next long rest, together with choices made since for that level.

**Choices left for later** (the card at the top of the Character pane, or ☰ → Choices to make)

- Choices skipped in Level up or the builder are kept, in whole or in part (1 of 2 spells leaves 1 open). The card counts them (“2 choices to make”) and disappears when nothing is open.
- The window lists them with their class and level. Tapping one opens the same picker as Level up, with the limits of the level it came from.
- A subclass picked late brings its features, hit points and own choices, including those from levels gained since.
- **Not taking this** turns a choice down: it stops counting and stays under “Turned down”, where **Bring back** opens it again.
- Each choice gets its own Roll history entry. **Undo last choice** takes it back and opens it again, until the next long rest or level-up.
- **Chosen** lists the ability score increases and feats picked for a level (Epic Boons and Fighting Styles too), each with **Take back**. It works at any time: the pick comes off the character and its choice is open again. Current HP only changes when it's above the new maximum. In Notes, the long-press actions of such a feature have **Take back a choice**, which opens this window.

**Import** (Create New → Import character)

1. Source: Dragon Ledger JSON, Fight Club 5e, Character Craft, with one line of “where to find the export” help; Choose file. “More apps coming soon” is plain text.
2. What was read: name, species, class, and a ✓ / ⚠ checklist (abilities, skills, spells, items, features). A file with several characters lists them all, ticked; untick the ones to leave out. When a character needs rules content that isn’t here, the step says whether it is still downloading or failed, with Try again after a failure (after either, the file is checked again and the matches picked by hand stay) and Continue anyway to match by hand (not when there are no classes at all: a character needs one). When the content arrives, the step updates by itself.
3. Fix what didn’t match: a best-guess match for each item to confirm, or keep as custom; offer to update 2014 options to 2024. A class must be matched. Species, background and subclass can be left blank; a spell, condition or creature without a match is left out. Skipped when everything matched.
4. Done: card preview, Back to Home / Open sheet. The original file is kept in the database so the import can be redone: card ⋮ menu → Import again, which adds a new character.

Fight Club 5e files (2014 rules, everything by name): exact names match by themselves, close ones are suggested. Ability scores, hit points, spell slots and coins stay as they are in the file. Its own features are added as custom features, except the ones the matched 2024 class, subclass, species or background already gives. Its picture becomes the card portrait; Dragon Ledger JSON exports leave it out.

Character Craft files (JSON, matched by name the same way): scores, hit points (temporary ones too), skills, spent spell slots, hit dice and uses, conditions, Exhaustion (the highest level when several are on), death saves, Inspiration, coins, attunement and item charges stay as they are; notes come along, the Treasure text becomes a note, the biography becomes the backstory, and only features the matched content doesn't give are added. Features of a subclass the character doesn’t have are left out, and step 2 lists them. A picture chosen on the device isn’t in the file. One from the web is only linked: step 2 names the website, and Import downloads the picture once (secure links that don’t redirect, whole JPEG or PNG files, at most 8 MB and 15 seconds, and only kept if they open). Without it the character is imported anyway, and step 4 says so. Single arrows and other ammunition matched to a stack such as “Arrows (20)” are counted in stacks, rounded up.

## Empty states

![Card color empty states](designs/parchment/38-card-color-empty-states.webp)
*Card color empty states: [Parchment](designs/parchment/38-card-color-empty-states.webp) · [Grimoire](designs/grimoire/38-card-color-empty-states.webp)*


Every list has an empty state: a dashed accent circle with an icon, a display-font title, one sentence, and the action that fills it. Sketch: board 25.

| Screen | Title | Actions |
| --- | --- | --- |
| Home (first run) | No heroes yet | Character Builder, Import character |
| Spellbook | No spells yet | + Add a spell |
| Inventory | Nothing carried | + Add item, Starting package |
| Journal | No notes yet | + New note |
| Any search | No match for “…” | Did-you-mean suggestion, Show all sources |

While rules content is missing, a slim bar under Home’s tabs says “Downloading rules content…”, or that some of it didn’t download, with Try again. It’s gone once everything is on the device.

## Open questions and assumptions

These are the decisions still open or made as best guesses; each needs a yes or a change before building.

- [x] Phone landscape: 2 panes or 1? **Decided (Phase 9.4): phones are locked to portrait, so there is no phone landscape layout.**
- [x] Opening a tab that is already in another pane: do the two panes swap? **Decided (Phase 9.4): yes, the two panes swap.**
- [ ] Proficiency bonus for Drake: +4 (Fight Club data) or +3 (level 6 rules)? Changing it lowers proficient skills, saves and attacks by 1.
- [x] Builder step order: Class → Background → Species (2024 order). The earlier worksheet decision was Race first. **Decided (Phase 9.9): Class first, the 2024 order.**
- [x] Builder can start above level 1 (to enter an existing character by hand). **Decided (Phase 9.9): yes, levels 1–20; the Details step asks for every choice up to the starting level.**
- [x] Creating a multiclass character without 13 in the primary abilities. **Decided (Phase 9.9): Review warns, Create still works. Level up blocks it.**
- [ ] Combat is a bar over the panes turned on from ☰, not its own tab.
- [x] Fast rolls apply automatic advantage/disadvantage from conditions (setting, on by default). **Decided (Phase 9.5): yes, from the character's own 2024 conditions (Blinded, Frightened, Incapacitated, Invisible, Poisoned, Prone, Restrained); Exhaustion is a −2 per level penalty, not disadvantage. Since Phase 10.2 features, items and active spells give it too, and what depends on the situation (Frightened, Grappled) is a button on the roll.**
- [ ] Settings has a 2024 / 2014 rules switch, 2024 default.
- [ ] “Match the device” theme switching exists, off by default.
- [ ] Over-capacity rule treats an overloaded pack as dragging (the 2024 rules only cap Speed while dragging, lifting or pushing).
- [ ] Use platinum on / Use electrum off by default.
- [x] Undo for HP, rests and level-ups lives in Roll history. **Decided (Phase 9.9): yes; a level-up's entry stores what it changed and Undo reverses it, until the next long rest or a later level-up (undoing that later one doesn't reopen it).**
- [ ] Known filter = spells learned or added; for prepared casters All is the full class list.

## Implementation notes

Build the theme and shared components first, then the sheet, then the flows around it.

**Build order**

1. Theme tokens + ThemeProvider (reuse the Database App’s pattern), fonts (Almendra SC, Cinzel, EB Garamond, bundled locally), textures.
2. Shared components: Sub-box, Popup, Pips, Chip/Badge, colorable Frame (SVG mask), Segmented control, Switch, Stepper, tapered Divider.
3. Gesture layer: one tap / long press handler used everywhere, with haptics.
4. Sheet shell: header, bottom tab bar, pane manager (layouts per device, active pane, drag, long-press picker, per-character memory).
5. Character pane, roll popups and the roll engine (fast roll, advantage, crit rules, Roll history).
6. Stats, Spells, Inventory, Notes panes.
7. HP, rests, combat bar, dice roller.
8. Home, Compendium, Settings.
9. Builder, Level up, Import (one converter per source format).

**Assets:** class badges (14 + character fallback), Dragon Ledger logo, wordmark and emblem, the 6 colorable stat frames and 6 colorable ability frames are in the asset zips and on the sketch canvas.

**Data the UI needs:** per-character pane layout, card color, tagline; roll and HP history (for undo); money log; per-skill overrides (proficiency, ability, copies); custom skills and features; feature text overrides; journal notes with tags; app settings from the Settings table.

Sources: [Dragon Ledger UI sketches canvas](https://claude.ai/artifact/A81s7skVxS2hky7JHTSnHM).
