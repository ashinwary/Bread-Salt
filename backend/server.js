// Bread & Salt backend: serves the static frontend and loads environment variables.
const path = require('path');

// Load .env from the repository root (one level up from backend/).
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

app.use(express.static(FRONTEND_DIR));

app.listen(PORT, () => {
  console.log(`Bread & Salt server running at http://localhost:${PORT}`);
});
