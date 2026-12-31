export const RUN_BACKUP_LABEL = "Before Process on production ";
export const RETENTION_DAYS = 30;

export type CloudBackup = {
  id?: unknown;
  label?: unknown;
  status?: unknown;
  created_at?: unknown;
};

const utcTime = (value: unknown) =>
  typeof value === "string"
    ? Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`)
    : Number.NaN;

export const isExpiredRunBackup = (backup: CloudBackup, now: number) =>
  typeof backup.id === "string" &&
  backup.id !== "" &&
  typeof backup.label === "string" &&
  backup.label.startsWith(RUN_BACKUP_LABEL) &&
  (backup.status === "DONE" || backup.status === "ERROR") &&
  utcTime(backup.created_at) < now - RETENTION_DAYS * 24 * 60 * 60_000;
