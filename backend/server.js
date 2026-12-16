// server.js

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from "cookie-parser";
import dotenv from 'dotenv';
dotenv.config();
import db from './models/index.js';
import mountRoutes from './routes/mountRoutes.js';
import { connectRedis } from './services/cacheService.js';
import { startAttendanceScheduler } from './scripts/processAttendance.js';
import { seedInitialUser } from './services/seedInitialUser.js';
import { startDailyReportScheduler } from './scripts/dailyReportService.js';
import { startCelebrationMailScheduler } from './scripts/celebrationMailService.js';

import { startBiometricPunchScheduler } from './scripts/biometricPunchService.js';
import { initializeNotifications } from './services/notificationOutboxService.js';
import { startNotificationWorker } from './scripts/notificationWorker.js';
import { startAbsenceNotificationJob } from './scripts/absenceNotificationJob.js';

const app = express();
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;
const shouldSync = process.env.DB_SYNC === "true";
const shouldAlter = process.env.DB_SYNC_ALTER === "true";

// Middleware
app.use(helmet());
const frontendPort = process.env.FRONTEND_PORT || 5173;
const frontendOrigin = process.env.FRONTEND_ORIGIN || `http://localhost:${frontendPort}`;
app.use(cors({
  origin: frontendOrigin,
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(morgan('combined'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health & root endpoints
app.get('/', (req, res) => {
  res.json({ message: 'Payroll Management API is running!' });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
  });
});

// Mount all routes from the separate file
mountRoutes(app);

// Start server
db.sequelize.authenticate()
  .then(async () => {
    console.log('Database connection established successfully.');
    //await connectRedis();
    if (shouldSync) {
      await db.sequelize.sync({
        alter: shouldAlter
      });
      console.log('All models were synchronized successfully.');
    } else {
      console.log('DB sync disabled (DB_SYNC != "true").');
    }

    await seedInitialUser(db);
    const notificationsReady = await initializeNotifications();

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
      startBiometricPunchScheduler();
      startAttendanceScheduler();
      if (notificationsReady) {
        startNotificationWorker();
        startAbsenceNotificationJob();
      }
      // startDailyReportScheduler();
      // startCelebrationMailScheduler();
    });
  })
  .catch(err => {
    console.error('Unable to connect to the database:', err);
    process.exit(1);
  });

export default app;
