/**
 * SQLite service layer for all content entities: classes, races, backgrounds,
 * spells, feats, items, monsters, and conditions. Handles both official SRD
 * records (source = 'srd2024') and user-created homebrew (source = 'homebrew').
 *
 * Called by importManager on first launch (seeding) and whenever a user
 * imports or creates homebrew content.
 */
