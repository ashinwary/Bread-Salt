// GET /api/menu: restaurant info and the full menu, with price ids for ordering.
// Reads from the database; falls back to the data/ files (without ids) if no database is configured.
const fs = require('fs');
const path = require('path');
const { isDatabaseConfigured, query } = require('../db');
const { sendJson, allowMethods, withErrors } = require('../http');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');

function menuFromFiles() {
  const restaurant = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'restaurant.json'), 'utf8'));
  const menuData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'menu.json'), 'utf8'));
  const menus = menuData.menus.map((menu) => ({
    name: menu.menu,
    note: menu.note || null,
    sections: menu.sections.map((section) => ({
      name: section.section,
      note: section.note || null,
      items: section.items.map((item) => ({
        name: item.name,
        description: item.description || null,
        prices: (item.prices || []).map((label) => ({ label })),
      })),
    })),
  }));
  return { restaurant, currency: menuData.currency, orderingAvailable: false, menus };
}

// Turns flat joined rows into nested menus → sections → items → prices.
function nestMenuRows(rows) {
  const menus = new Map();
  const sections = new Map();
  const items = new Map();
  for (const row of rows) {
    if (!menus.has(row.menu_id)) {
      menus.set(row.menu_id, { name: row.menu_name, note: row.menu_note, sections: [] });
    }
    if (!sections.has(row.section_id)) {
      const section = { name: row.section_name, note: row.section_note, items: [] };
      sections.set(row.section_id, section);
      menus.get(row.menu_id).sections.push(section);
    }
    if (!items.has(row.item_id)) {
      const item = { id: row.item_id, name: row.item_name, description: row.description, prices: [] };
      items.set(row.item_id, item);
      sections.get(row.section_id).items.push(item);
    }
    if (row.price_id) {
      items.get(row.item_id).prices.push({ id: row.price_id, label: row.label, orderable: row.amount_cents !== null });
    }
  }
  return [...menus.values()];
}

async function menuFromDatabase() {
  const [info] = await query('SELECT data FROM restaurant_info WHERE id = 1');
  const rows = await query(
    `SELECT m.id AS menu_id, m.name AS menu_name, m.note AS menu_note,
            s.id AS section_id, s.name AS section_name, s.note AS section_note,
            i.id AS item_id, i.name AS item_name, i.description,
            p.id AS price_id, p.label, p.amount_cents
       FROM menus m
       JOIN menu_sections s ON s.menu_id = m.id AND s.active
       JOIN menu_items i ON i.section_id = s.id AND i.active
       LEFT JOIN menu_item_prices p ON p.item_id = i.id
      WHERE m.active
      ORDER BY m.sort_order, s.sort_order, i.sort_order, p.sort_order`,
  );
  return { restaurant: info ? info.data : null, currency: 'CAD', orderingAvailable: true, menus: nestMenuRows(rows) };
}

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['GET'])) return;
  const body = isDatabaseConfigured() ? await menuFromDatabase() : menuFromFiles();
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  sendJson(res, 200, body);
});
