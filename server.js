import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const app = createApp({
  dbPath: path.join(__dirname, 'db', 'lms.db'),
  uploadsDir: path.join(__dirname, 'uploads'),
  publicDir: path.join(__dirname, 'public')
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ClassFiles LMS running on http://localhost:${PORT}`);
});
