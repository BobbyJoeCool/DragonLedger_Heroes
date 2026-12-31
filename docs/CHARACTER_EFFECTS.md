# What can change a character

How everything gets onto the character sheet, what may change a number there, and how each change is traced and taken off again. The custom content wizard ([#62](https://github.com/BobbyJoeCool/DragonLedger_Heroes/issues/62)) follows this map.

**Status:** the design for Phase 10, decided on 2026-12-29. Each table says what works in the app today and what is planned.

## The rule

> **Every change to a number belongs to one source: a feature, an item, a spell or a condition. The sheet names that source, and the change can be switched off or removed there.**

A level never changes a stat by itself. It gives the character a **feature**, and the feature can change the stat.

| | Example |
|---|---|
| **Not allowed** | A custom class says "Level 6: +1 AC". |
| **Allowed** | At level 6 the class gives the feature *Hardened Skin*, and *Hardened Skin* gives +1 AC. |

Three words used on this page:

- **Giver:** hands out features and spells. Classes, subclasses, species, backgrounds and choices are givers. A giver sets its own [basics](#basics), such as a class's hit die or a species' speed, but never adds a bonus.
- **Source:** can change stats. Features, items, spells and conditions are sources.
- **Effect:** one change made by one source, such as "+1 AC".

## The whole picture

```mermaid
flowchart LR
    subgraph givers["GIVERS: hand things out"]
        classLevel["Class level"]
        subclassLevel["Subclass level"]
        species["Species"]
        background["Background"]
        choice["Player's choice"]
        hand["Added by hand"]
    end

    subgraph sources["SOURCES: can change stats"]
        feature["Feature, feat or trait"]
        item["Item"]
        spell["Active spell"]
        condition["Condition"]
    end

    effect(["Effect, with its source's name"])
    stat["Number on the sheet"]

    classLevel --> feature
    subclassLevel --> feature
    species --> feature
    background --> feature
    choice --> feature
    hand --> feature
    hand --> item
    hand --> spell
    hand --> condition

    feature -->|"while the character has it"| effect
    item -->|"while worn, held or attuned"| effect
    spell -->|"while active"| effect
    condition -->|"while on the character"| effect
    effect --> stat
```

There is no arrow from a giver to an effect. That missing arrow is the rule.

### Basics

Basics are the starting numbers a character is built on. They are the only numbers a giver sets directly, and the sheet still names where they come from.

| Giver | Its basics |
|---|---|
| Class level | Hit die, proficiency bonus, spell slots, class table numbers such as Sneak Attack dice |
| First class | Two saving throw proficiencies, armor, weapon and skill proficiencies |
| Species | Size and base speed |
| Background | Two skills and a tool |
| Player | The six starting ability scores |

Anything that isn't in this table has to come from a feature, an item, a spell or a condition.

## How a feature gets onto the sheet

```mermaid
flowchart TD
    level["Gain a class level"] --> table["Class table: what does this level give?"]
    table --> basics["Level basics: hit die, proficiency bonus, spell slots, class table numbers"]
    table --> fixed["A set feature, such as Unarmored Defense"]
    table --> pick["A feature with a choice"]

    pick --> asi["Ability Score Improvement"]
    pick --> feat["Feat"]
    pick --> sub["Subclass"]
    pick --> prof["Skills, tools or weapon mastery"]
    pick --> spells["Spells"]
    pick --> later["Left for later"]

    later -.->|"made on the sheet"| pick
    sub --> subfeature["Subclass features, up to this level"]

    fixed --> sheet["Features on the sheet"]
    asi --> sheet
    feat --> sheet
    prof --> sheet
    subfeature --> sheet
    spells --> spellbook["Spells pane"]

    sheet --> effects(["Their effects, if they have any"])
```

**Level basics** are traced to the class and level ("Fighter 6"). Everything else a level gives is a feature.

## How everything gets added and removed

| What | How it's added | How it's removed today | Planned |
|---|---|---|---|
| Class or subclass feature | Gaining the level | Undo the level-up, until the next long rest, or switch off its effects in Notes at any time. Hiding it doesn't stop its effect. | No change |
| Ability Score Improvement, or a feat picked for a level | Builder, Level up, or a choice made later | Undo, until the next long rest | Take the choice back at any time; it returns to the choices to make |
| Feat added from the Compendium | Add to character | Remove feat, in Notes | No change |
| Species trait | Picking the species | Switch off its effects, or hide it | No change |
| Background feature, feat and ability scores | Picking the background | Switch off its effects, or hide it | No change |
| Custom feature | Notes, or an import | Delete, in Notes | No change |
| Item | Inventory, Compendium, or starting equipment | Take it off, or remove it | Its effects stop when it's taken off or attunement ends |
| Known spell | Spells pane, Compendium, or a choice | Remove it from the spell list | No change |
| Active spell | Not possible | Not possible | Start it on the character, also when someone else cast it; end it by hand, when its time runs out, or when concentration drops |
| Condition | Conditions box | Remove it, or let its time run out | No change |

Effects can be switched off one by one, or all at once with the whole feature.

**Switching off** an effect leaves its source on the character and applies to that character only. **Removing** a source removes all its effects.

## What can change each number

**Yes** works today, **planned** comes with Phase 10, and **no** is never allowed.

| Number on the sheet | Set as a basic | Features, feats and traits | Items | Active spells | Conditions |
|---|---|---|---|---|---|
| Ability scores | yes: starting scores | yes | planned | planned | planned |
| Maximum HP | yes: hit die, each level | yes | planned | planned | planned |
| Armor Class | no | yes | armor and shields: yes; magic bonuses: planned | planned | planned |
| Initiative | no | yes | planned | planned | advantage and Exhaustion: yes |
| Speed, and fly, climb, swim, burrow | yes: species | yes | too much weight: yes; bonuses: planned | planned | Exhaustion: yes; others: planned |
| Saving throws | yes: the first class's two saves | planned | planned | planned | disadvantage and Exhaustion: yes |
| Skills and tools | yes: class and background | proficiency from a choice: yes; bonuses: planned | planned | planned | disadvantage and Exhaustion: yes |
| Attack rolls | no | planned | the weapon itself: yes; magic bonuses: planned | planned | advantage, disadvantage and Exhaustion: yes |
| Damage rolls | no | planned | the weapon itself: yes; magic bonuses: planned | planned | no |
| Spell save DC and spell attack | no | planned | planned | planned | planned |
| Resistances and immunities | no | planned | planned | planned | planned |
| Darkvision and other senses | no | planned | planned | planned | no |
| Carrying capacity | no | planned | planned | planned | no |
| Attunement slots | no | planned | planned | no | no |
| Resource pools, such as Rage | no | planned; uses set by hand in Notes: yes | charges: planned | no | no |
| Proficiency bonus, hit dice, spell slots | yes: level | no | no | no | no |

Some of the "planned" cells already count when the effect comes from an imported character. The app can add them up, but nothing in it can create them yet.

### What can add features and spells

| | Can add features | Can add spells |
|---|---|---|
| Class or subclass level | yes | yes, through a feature |
| Species, background | yes | yes, through a feature |
| Feature with a choice | yes, the feat or option picked | yes |
| Item | **no**, it carries its own effects | planned, while worn or attuned |
| Active spell, condition | **no** | **no** |

Something temporary never adds a feature, so taking off a ring or ending a spell can't leave anything behind.

## How one number is worked out

```mermaid
flowchart TD
    start["Find every effect on this number"] --> drop["Leave out effects that don't count"]
    drop -.- why["Not worn or already ended<br/>Switched off by the player<br/>Same effect counted already"]
    drop --> base["1. Take the best base value"]
    base --> add["2. Add every bonus"]
    add --> cap["3. Add increases that have a maximum"]
    cap --> less["4. Apply penalties and limits"]
    less --> manual{"Set by hand?"}
    manual -->|"yes"| handvalue["Show the player's number, and what it would be"]
    manual -->|"no"| total["Show the total, one line per source"]
```

- **Best base value:** two ways to set the same number don't add up. A character with two kinds of Unarmored Defense uses the better one.
- **Same effect:** the same feature or spell from two places counts once.
- **Set by hand:** the player can always overrule the math, and clear it again. Every number on the sheet has this (`src/engine/byHand.ts`), and so do hit dice, spell slots and skill proficiencies.

### Example: Armor Class

| Line in the long-press popup | Amount | Source | How to stop it |
|---|---|---|---|
| Chain Mail | 16 | Item | Take it off |
| Shield | +2 | Item | Take it off |
| Hardened Skin | +1 | Feature, Custom class 6 | Switch it off on the feature |
| Ring of Protection | +1 | Item, attuned | End attunement |
| Shield of Faith | +2 | Active spell | End the spell |
| **Total** | **22** | | |

Tapping a line opens its source. Today this popup shows Chain Mail, Shield and Hardened Skin. The ring and the spell come with Phase 10.2.

## What the wizard offers

The wizard shows effect fields only on sources, so custom content can't break the rule.

```mermaid
flowchart TD
    new["Create custom content"] --> kind{"What kind?"}
    kind --> giver["Class, subclass, species or background"]
    kind --> source["Feature, feat, item, spell or condition"]
    kind --> monster["Monster"]

    giver --> basics["Its own basics"]
    giver --> addfeature["Add a feature: pick one or create one"]
    addfeature --> source
    source --> addeffect["Add an effect: number, amount and when it counts"]
    monster --> block["Its own stat block, nothing on a character"]
```

| Kind | Basics it sets | Gives features | Has effects |
|---|---|---|---|
| Class | Hit die, saving throws, proficiencies, starting equipment, spellcasting, class table | Yes, by level | **No** |
| Subclass | Its class, spellcasting | Yes, by level | **No** |
| Species | Size, base speed | Yes | **No** |
| Background | Skills, tool, equipment, ability score options | Yes, and one feat | **No** |
| Feature, feat, species trait | Name, text, prerequisite, uses | Only through a choice | Yes |
| Equipment, magic item | Weight, cost, damage, base Armor Class, rarity, attunement | **No** | Yes, while worn, held or attuned |
| Spell | Level, school, casting time, range, duration, damage | **No** | Yes, while active |
| Condition | Name, text | **No** | Yes, while on the character |
| Monster | Its whole stat block | **No** | **No**, not on a character |

## Where the app breaks the rule today

| Gap | Fixed in |
|---|---|
| Resource pools aren't made from class features; the player sets up each one in Notes | Phase 10.10 |
| Class skills picked in the Character Builder are saved as if set by hand, so the sheet can't say the class gave them | Phase 10.1 |
| Bonuses from magic items don't count | Phase 10.2 |
| Spells can't be active on a character, so their bonuses don't count | Phase 10.2 |
| Conditions only affect rolls, and Exhaustion also speed; the rules for them are fixed in the code | Phase 10.2 |
| Bonuses are only found when a feature's text matches a known sentence ([Numbers from features](UI_DESIGN.md)) | Phase 10.4 |

## Decided for custom content

| Question | Decision |
|---|---|
| When custom content is edited, do characters who have it change too? | Yes, so a fix reaches everyone. Effects a player switched off stay off. |
| What happens to a character when custom content they use is deleted? | They keep a copy that says the original is gone. |
| Can every number be set by hand? | Yes. It shows as "Set by hand" and can be cleared. |
| Is one effect switched off, or the whole feature? | Both: a switch for each effect, and one for the whole feature. |
| Do class skills picked before Phase 10.1 change to come from the class? | No. Existing characters keep them as set by hand. |
