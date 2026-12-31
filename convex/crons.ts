/**
 * Scheduled cron jobs for the Security Manager.
 *
 * - Daily vulnerability scan at 6:00 AM UTC (2:00 AM ET)
 *   Scans all sites' plugins against WPVulnerability.net CVE data
 *   and sends Slack alerts for any new findings.
 */
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Daily plugin sync before the vuln scan so scores use fresh plugin data
crons.daily(
  "daily-plugin-sync",
  { hourUTC: 5, minuteUTC: 0 },
  internal.sync.syncEverythingInternal,
  {},
);

// Run vulnerability scan daily at 6 AM UTC (2 AM ET)
// The `notify: true` flag tells scanAllSites to send Slack alerts for new vulns
crons.daily(
  "daily-vuln-scan",
  { hourUTC: 6, minuteUTC: 0 },
  internal.vulnScan.scanAllSitesInternal,
  { notify: true },
);

// Daily PHP version sweep — keeps phpVersion/phpCheckedAt fresh without
// anyone clicking Sync. Staggered across the suite to spread Rocket.net load.
crons.daily(
  "daily-php-sweep",
  { hourUTC: 10, minuteUTC: 0 },
  internal.phpVersions.syncBatch,
  { offset: 0 },
);

crons.daily(
  "daily-run-backup-cleanup",
  { hourUTC: 7, minuteUTC: 0 },
  internal.backupCleanup.run,
  { offset: 0 },
);

export default crons;
