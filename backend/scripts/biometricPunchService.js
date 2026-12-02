import { pathToFileURL } from "url";
import cron from "node-cron";
import { executeFetchPunches } from "../controllers/biometricPunchController.js";

let isPunchFetchJobRunning = false;

export const startBiometricPunchScheduler = () => {
  const cronExpression = process.env.BIOMETRIC_PUNCH_CRON || "*/1 * * * *";
  const timezone = "Asia/Kolkata";

  cron.schedule(
    cronExpression,
    async () => {
      if (isPunchFetchJobRunning) {
        console.warn("[biometric-fetch-cron] Previous punch fetch cycle still active, skipping.");
        return;
      }
      isPunchFetchJobRunning = true;

      try {
        const newLogs = await executeFetchPunches();
        console.log(`[biometric-fetch-cron] Completed cycle: fetched ${newLogs.length} new punch(es).`);
      } catch (error) {
        console.error("[biometric-fetch-cron] Error during fetch cycle:", error.message);
      } finally {
        isPunchFetchJobRunning = false;
      }
    },
    { timezone }
  );

  console.log(`[biometric-fetch-cron] Scheduled with "${cronExpression}" [${timezone}].`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startBiometricPunchScheduler();
}

export default startBiometricPunchScheduler;
