# Writing your own content

How to write a class or background so the Character Builder can read it. This page covers **starting equipment**. The app shows a shorter version under **Settings → Content sources → How to write your own**.

Conditions can be written in the app: **Compendium → Conditions → + New**, or **+ CREATE NEW → Custom content…** on Home. The app has no editor for your own classes and backgrounds yet; [#62](https://github.com/BobbyJoeCool/DragonLedger_Heroes/issues/62) adds one, a kind at a time. Until then, this describes the text the builder understands in any class or background it loads.

## Where the text goes

| For a | Starting equipment | Tool proficiency |
|---|---|---|
| Background | `equipment` | `toolProficiencies` (a JSON list) |
| Class | The **Starting Equipment** row of its core traits table | The **Tool Proficiencies** row of the same table |

A table row has to stay on one line. To write several choices in it, start each with `•`, or put `<br>` between them.

## Whole packages

This is how the SRD (Open5e) writes it. Put a letter in brackets before each package and commas between its items:

```text
Choose A or B: (A) Spear, 2 Daggers, Explorer's Pack, and 28 GP; or (B) 50 GP
```

- Add `(C)`, `(D)` and so on for more packages.
- Write gold as a number and `GP`. A package can be only gold.
- Packs are unpacked into what they contain.

## Several separate choices

This is how Fight Club 5e files and the 2014 rules write it. Each choice is a line of its own that starts with `•`, `-` or `*`:

```text
• (a) a greataxe or (b) any martial melee weapon
• (a) two handaxes or (b) any simple weapon
• An explorer's pack and four javelins
```

- The player picks one option per line.
- A line without letters is always given.
- Letters can be upper or lower case.
- Between items, use commas or "and".
- `(if proficient)` after an item is shown to the player, who decides; the app doesn't check it.

## How many

Put a number or a word (up to ten, and twenty) in front of the item. For ammunition, the number can also go in brackets after it:

```text
• Two daggers, 6 Javelins, and arrows (20)
```

Ammunition comes in whole stacks: `arrows (30)` gives two stacks of 20.

## A choice inside a package

When the text fits several items, the builder shows a button that opens the list.

| Write | The player picks |
|---|---|
| `any simple weapon`, `any martial weapon` | A weapon of that kind |
| `any simple melee weapon`, `any martial ranged weapon` | The same, only melee or ranged |
| `two martial weapons` | Two weapons, one at a time |
| `Holy Symbol` | Amulet, Emblem or Reliquary |
| `Druidic Focus` | Sprig of Mistletoe, Wooden Staff or Yew Wand |
| `Musical Instrument of your choice` | An instrument |
| `Gaming Set` | A gaming set |
| `Artisan's Tools` | A set of artisan's tools |
| `Artisan's Tools or Musical Instrument` | One from either list |

To pick for the player, put the kind in brackets: `Druidic Focus (Yew Wand)`.

Any item name shared before a comma works the same way: if your content has "Banner, Red" and "Banner, Blue", `Banner` asks which.

## A tool that comes with its proficiency

Write the tool proficiency as a choice of one:

```text
Choose one kind of Gaming Set
```

Then write `(same as above)`, or `chosen for the tool proficiency above`, after the item:

```text
Choose A or B: (A) Spear, Gaming Set (same as above), and 14 GP; or (B) 50 GP
```

The player picks once and gets the item and the proficiency. With the gold, the builder still asks for the tool, for the proficiency alone.

## Several tool proficiencies

A class can let the player pick more than one tool. In its **Tool Proficiencies** row, write how many and which kind:

```text
Choose 3 Musical Instruments
```

The builder asks for these on its Details step, for the proficiency alone. This works for the character's first class. An added class brings one instrument if it's named Bard, and otherwise none, as in the 2024 rules.

## Names the app doesn't know

An item that isn't in the app's content is added as a custom item with the name as written. The Equipment step marks it "(custom)", which is also a quick way to spot a typo.
