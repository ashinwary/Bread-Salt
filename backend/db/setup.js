// Creates the tables and seeds the menu and restaurant info from data/.
// Run with: npm run db:setup, or the "Set up database" button on /admin.html. Safe to re-run.
const fs = require('fs');
const path = require('path');

// Loads .env when dotenv is installed (backend/); on a server the variables are already set.
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
} catch {
  // dotenv not installed: rely on the environment.
}

const { withTransaction, closePool } = require('../db');

const ROOT_DIR = path.join(__dirname, '..', '..');

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, relativePath), 'utf8'));
}

// Reads the dollar figure from a listed price such as "5 pieces $9.99"; null if there isn't exactly one.
function amountCentsFromLabel(label) {
  const matches = label.match(/\$\s?(\d+)(?:\.(\d{2}))?/g);
  if (!matches || matches.length !== 1) return null;
  const [, dollars, cents = '00'] = matches[0].match(/\$\s?(\d+)(?:\.(\d{2}))?/);
  return Number(dollars) * 100 + Number(cents);
}

async function upsertReturningId(client, sql, params) {
  const { rows } = await client.query(sql, params);
  return rows[0].id;
}

// Marks everything inactive, then re-activates and updates what is still in menu.json.
// Rows are never deleted, so past orders keep their links to menu prices where possible.
async function seedMenu(client, menuData) {
  await client.query('UPDATE menus SET active = false');
  await client.query('UPDATE menu_sections SET active = false');
  await client.query('UPDATE menu_items SET active = false');

  let itemCount = 0;
  for (const [menuIndex, menu] of menuData.menus.entries()) {
    const menuId = await upsertReturningId(
      client,
      `INSERT INTO menus (name, note, sort_order, active) VALUES ($1, $2, $3, true)
       ON CONFLICT (name) DO UPDATE SET note = EXCLUDED.note, sort_order = EXCLUDED.sort_order, active = true
       RETURNING id`,
      [menu.menu, menu.note || null, menuIndex],
    );

    for (const [sectionIndex, section] of menu.sections.entries()) {
      const sectionId = await upsertReturningId(
        client,
        `INSERT INTO menu_sections (menu_id, name, note, sort_order, active) VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (menu_id, name) DO UPDATE SET note = EXCLUDED.note, sort_order = EXCLUDED.sort_order, active = true
         RETURNING id`,
        [menuId, section.section, section.note || null, sectionIndex],
      );

      for (const [itemIndex, item] of section.items.entries()) {
        const itemId = await upsertReturningId(
          client,
          `INSERT INTO menu_items (section_id, name, description, sort_order, active) VALUES ($1, $2, $3, $4, true)
           ON CONFLICT (section_id, name) DO UPDATE
             SET description = EXCLUDED.description, sort_order = EXCLUDED.sort_order, active = true
           RETURNING id`,
          [sectionId, item.name, item.description || null, itemIndex],
        );
        await seedPrices(client, itemId, item.prices || []);
        itemCount += 1;
      }
    }
  }
  return itemCount;
}

async function seedPrices(client, itemId, labels) {
  await client.query('DELETE FROM menu_item_prices WHERE item_id = $1 AND NOT (label = ANY($2::text[]))', [itemId, labels]);
  for (const [priceIndex, label] of labels.entries()) {
    await client.query(
      `INSERT INTO menu_item_prices (item_id, label, amount_cents, sort_order) VALUES ($1, $2, $3, $4)
       ON CONFLICT (item_id, label) DO UPDATE SET amount_cents = EXCLUDED.amount_cents, sort_order = EXCLUDED.sort_order`,
      [itemId, label, amountCentsFromLabel(label), priceIndex],
    );
  }
}

// Applies the schema and seeds data; returns counts. Used by the CLI below and by POST /api/admin.
async function setupDatabase() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const restaurant = readJson('data/restaurant.json');
  const menuData = readJson('data/menu.json');

  const itemCount = await withTransaction(async (client) => {
    await client.query(schema);
    await client.query(
      `INSERT INTO restaurant_info (id, data, updated_at) VALUES (1, $1, now())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [restaurant],
    );
    return seedMenu(client, menuData);
  });
  return { menus: menuData.menus.length, items: itemCount };
}

async function main() {
  const { menus, items } = await setupDatabase();
  console.log(`Database ready: schema applied, ${menus} menus and ${items} items seeded.`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error('Database setup failed:', error.message);
      process.exitCode = 1;
    })
    .finally(closePool);
}

module.exports = { setupDatabase, amountCentsFromLabel };
