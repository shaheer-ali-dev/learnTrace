require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Basic uptime check (will move to routes/health.routes.js later)
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  });
});

// TODO: app.use('/api', require('./routes'));
// TODO: app.use(require('./middleware/errorHandler'));

async function start() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error('MONGO_URI is missing. Copy .env.example to .env and fill it in.');
    }
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB connected');

    app.listen(PORT, () => console.log(`LearnTrace backend running on port ${PORT}`));
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

start();
