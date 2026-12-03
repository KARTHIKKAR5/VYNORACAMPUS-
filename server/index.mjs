import http from 'node:http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from './config/db.mjs';
import { seedDatabase } from './seeds/seed.mjs';
import { setupSocketIO } from './sockets/index.mjs';

// Route modules
import authRouter from './routes/auth.mjs';
import usersRouter from './routes/users.mjs';
import clubsRouter from './routes/clubs.mjs';
import announcementsRouter from './routes/announcements.mjs';
import eventsRouter from './routes/events.mjs';
import projectsRouter from './routes/projects.mjs';
import communityRouter from './routes/community.mjs';
import messagesRouter from './routes/messages.mjs';
import notificationsRouter from './routes/notifications.mjs';
import timetableRouter from './routes/timetable.mjs';
import resourcesRouter from './routes/resources.mjs';
import servicesRouter from './routes/services.mjs';
import productsRouter from './routes/products.mjs';
import ordersRouter from './routes/orders.mjs';
import reportsRouter from './routes/reports.mjs';
import adminRouter from './routes/admin.mjs';
import searchRouter from './routes/search.mjs';
import studentsRouter from './routes/students.mjs';
import connectionsRouter from './routes/connections.mjs';
import clubHeadRouter from './routes/club-head.mjs';
import dailyTasksRouter from './routes/daily-tasks.mjs';
import leetCodeRouter from './routes/leetcode.mjs';
import dailyQuotesRouter from './routes/daily-quotes.mjs';
import dashboardRouter from './routes/dashboard.mjs';
import { authenticate } from './middleware/auth.mjs';

dotenv.config();

const app = express();
const httpServer = http.createServer(app);

// Setup Socket.IO
const io = setupSocketIO(httpServer);
app.set('io', io);

// Middleware
const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(process.env.CLIENT_URL ? [process.env.CLIENT_URL.trim(), process.env.CLIENT_URL.trim().replace(/\/$/, '')] : [])
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') {
        return callback(null, true);
      }
      if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
        return callback(null, true);
      }
      return callback(new Error('Origin is not allowed by CORS'), false);
    },
    credentials: true
  })
);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Vynora-CSRF', 'required');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use('/api', authenticate);

// Health check for Render and external monitors
app.get(['/', '/health', '/api/health', '/api/v1/health'], (req, res) => {
  res.json({
    status: 'healthy',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'connecting',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    platform: 'Vynora Campus+ API'
  });
});

app.get(['/ready', '/api/ready'], (req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  res.status(databaseReady ? 200 : 503).json({
    status: databaseReady ? 'ready' : 'not_ready',
    database: databaseReady ? 'connected' : 'unavailable'
  });
});

// Mount API v1 routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', usersRouter);
app.use('/api/v1/clubs', clubsRouter);
app.use('/api/v1/announcements', announcementsRouter);
app.use('/api/v1/events', eventsRouter);
app.use('/api/v1/projects', projectsRouter);
app.use('/api/v1/community', communityRouter);
app.use('/api/v1/conversations', messagesRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/timetable', timetableRouter);
app.use('/api/v1/resources', resourcesRouter);
app.use('/api/v1/campus-services', servicesRouter);
app.use('/api/v1/products', productsRouter);
app.use('/api/v1/orders', ordersRouter);
app.use('/api/v1/reports', reportsRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/search', searchRouter);
app.use('/api/v1/students', studentsRouter);
app.use('/api/v1/connections', connectionsRouter);
app.use('/api/v1/club-head', clubHeadRouter);
app.use('/api/v1/tasks', dailyTasksRouter);
app.use('/api/v1/leetcode', leetCodeRouter);
app.use('/api/v1/gita', dailyQuotesRouter);
app.use('/api/v1/dashboard', dashboardRouter);

// Backwards-compatible legacy route aliases
app.use('/api/auth', authRouter);
app.use('/api/timetable', timetableRouter);

// 404 handler
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Centralized error handler
app.use((err, req, res, _next) => {
  console.error('[Server Error]', err.stack || err.message);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error occurred.',
    timestamp: new Date().toISOString()
  });
});

// Process-level crash prevention
process.on('uncaughtException', (err) => {
  console.error('[Process Uncaught Exception]', err.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Process Unhandled Rejection]', reason?.message || reason);
});

// Startup sequence: bind port immediately so Render health checks succeed instantly
const listenPort = Number(process.env.PORT) || 8787;

httpServer.listen(listenPort, '0.0.0.0', () => {
  console.info(`================================================`);
  console.info(` VYNORA CAMPUS+ SERVER RUNNING ON 0.0.0.0:${listenPort}`);
  console.info(` API Base: http://0.0.0.0:${listenPort}/api/v1`);
  console.info(` Health Check: http://0.0.0.0:${listenPort}/health`);
  console.info(` Socket.IO: ws://0.0.0.0:${listenPort}`);
  console.info(`================================================`);
});

// Asynchronously initialize database and seeds in background
(async function initDatabase() {
  try {
    await connectDB();
    if (mongoose.connection.readyState === 1) {
      await seedDatabase().catch((err) => console.warn('[Seed Error]', err.message));
    } else {
      console.warn('[Seed Skipped] Database is not connected yet; skipping initial seed.');
    }
  } catch (err) {
    console.error('[DB Startup Error]', err.message);
  }
})();

