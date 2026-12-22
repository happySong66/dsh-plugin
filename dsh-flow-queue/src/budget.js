import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Workspace-local natural day key (local time zone).
export function localDayKey(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

function emptyData() {
  return { format: 1, days: {}, reservations: {} };
}

// Persistent local-day counter per workspace. It lives beside the queue files so
// archiving or recreating a queue never resets the count, and it survives restarts.
export class CloudBudget {
  constructor(file, now = () => Date.now()) {
    this.file = file;
    this.now = now;
  }

  read() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!data || typeof data !== 'object') return emptyData();
      return {
        format: 1,
        days: data.days && typeof data.days === 'object' ? data.days : {},
        reservations: data.reservations && typeof data.reservations === 'object' ? data.reservations : {},
      };
    } catch {
      return emptyData();
    }
  }

  write(data) {
    // Drop reservation tombstones after 45 days; day counters after 14 days.
    const now = this.now();
    for (const [id, item] of Object.entries(data.reservations)) {
      if (Number.isFinite(item?.at) && now - item.at > 45 * 86400000) delete data.reservations[id];
    }
    for (const [day, item] of Object.entries(data.days)) {
      if (Number.isFinite(item?.updatedAt) && now - item.updatedAt > 14 * 86400000) delete data.days[day];
    }
    write(this.file, data);
  }

  status(limit) {
    const data = this.read();
    const day = localDayKey(this.now());
    const used = Number.isInteger(data.days[day]?.count) ? data.days[day].count : 0;
    return { day, used, limit, allowed: limit > 0 && used < limit };
  }

  // Atomically reserve one remote development dispatch before it is submitted.
  // Repeating the same reservationId returns the existing decision (no double charge).
  reserve({ limit, reservationId, taskId, generation, stageIndex, model }) {
    const data = this.read();
    const day = localDayKey(this.now());
    const existing = data.reservations[reservationId];
    if (existing) {
      return {
        ok: existing.state !== 'released',
        duplicate: true,
        reservation: existing,
        status: this.status(limit),
      };
    }
    if (!Number.isInteger(limit) || limit <= 0) return { ok: false, reason: 'limit', status: this.status(limit) };
    const used = Number.isInteger(data.days[day]?.count) ? data.days[day].count : 0;
    if (used >= limit) return { ok: false, reason: 'limit', status: this.status(limit) };
    const record = {
      id: reservationId,
      day,
      at: this.now(),
      state: 'reserved',
      taskId: taskId ?? null,
      generation: generation ?? null,
      stageIndex: stageIndex ?? null,
      model: model ?? null,
    };
    data.days[day] = { count: used + 1, updatedAt: this.now() };
    data.reservations[reservationId] = record;
    this.write(data);
    return { ok: true, reservation: record, day, used: used + 1, status: this.status(limit) };
  }

  charge(reservationId) {
    const data = this.read();
    const item = data.reservations[reservationId];
    if (!item || item.state !== 'reserved') return false;
    item.state = 'charged';
    item.chargedAt = this.now();
    this.write(data);
    return true;
  }

  // Only an explicit "not committed" receipt may release a reservation.
  release(reservationId) {
    const data = this.read();
    const item = data.reservations[reservationId];
    if (!item || item.state === 'released') return false;
    // A charged or unknown admission is never refunded automatically.
    if (item.state !== 'reserved') return false;
    const day = data.days[item.day];
    if (day && Number.isInteger(day.count) && day.count > 0) day.count -= 1;
    item.state = 'released';
    item.releasedAt = this.now();
    this.write(data);
    return true;
  }

  // Admission unknown: keep the reservation occupied, never double charge.
  markUnknown(reservationId) {
    const data = this.read();
    const item = data.reservations[reservationId];
    if (!item || item.state !== 'reserved') return false;
    item.state = 'unknown';
    item.unknownAt = this.now();
    this.write(data);
    return true;
  }
}
