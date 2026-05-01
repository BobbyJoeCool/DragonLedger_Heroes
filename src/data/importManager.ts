/**
 * Validates and imports content JSON into the database. Accepts any JSON array
 * whose records match a known ContentBase schema (ClassDefinition, SpellDefinition,
 * etc.), validates the structure, sets source = 'homebrew' on user uploads, and
 * delegates to contentDb for insertion.
 *
 * Also called internally on first launch to seed the DB from the
 * src/data/dnd5e2024/*.json files with source = 'srd2024'.
 */
