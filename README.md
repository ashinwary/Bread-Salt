# Bread & Salt

Web app for Bread & Salt Afghan Cuisine (Mississauga, ON). Static site in `frontend/`, API and Postgres database in `backend/` (see `backend/README.md`), Vercel functions in `api/`.

```
bread-and-salt/
├── frontend/
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── admin.html       # staff admin page (orders, reservations, enquiries, messages, chat log)
│   └── assets/          # logo.png goes here (see LOGO_SOURCE.md)
├── api/                 # Vercel serverless functions (thin wrappers over backend/routes)
├── backend/             # API routes, Postgres schema and seed, chatbot
├── data/
│   ├── restaurant.json  # name, address, phone, email, hours
│   └── menu.json        # 14 menus, 129 items, prices in CAD
├── prompts/             # chatbot and agent prompts (later)
├── CLAUDE.md          # instructions for Claude
└── README.md
```

Content in `data/` was taken from https://www.breadsaltcuisine.com on 2026-12-16.
