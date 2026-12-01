const DAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Parse a Date, YYYY-MM-DD string, or ISO timestamp into local midnight.
 * Returns null if missing or invalid.
 */
export function toLocalDay(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const d = new Date(value);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const str = String(value).trim();
  const dateOnlyMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d));
    dt.setHours(0, 0, 0, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
}

export function addDaysLocal(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function toDateStr(date) {
  if (!date || Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDDMMYYYY(date) {
  if (!date || Number.isNaN(date.getTime())) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** Monday (00:00 local) of the week containing `date` (Mon-Sun week). */
export function getMondayOfWeek(date) {
  const d = toLocalDay(date) || toLocalDay(new Date());
  const dow = d.getDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysLocal(d, diffToMonday);
}

/** Date of `dayName` inside the Mon-Sun week starting at `weekMonday`. */
export function getWeekDateForDayName(weekMonday, dayName) {
  const target = DAY_INDEX[String(dayName || "Monday").trim().toLowerCase()];
  if (target == null || !weekMonday) return null;
  const offset = target === 0 ? 6 : target - 1;
  return addDaysLocal(weekMonday, offset);
}

/** First occurrence of `dayName` on or after `anchorDate`. */
export function firstOccurrenceOnOrAfter(anchorDate, dayName) {
  const anchor = toLocalDay(anchorDate);
  const target = DAY_INDEX[String(dayName || "Monday").trim().toLowerCase()];
  if (!anchor || target == null) return null;
  const diff = (target - anchor.getDay() + 7) % 7;
  return addDaysLocal(anchor, diff);
}

/**
 * Compute effective weekly checklist status, scheduled due date for that cycle,
 * weekly rollover flags, and Overdue / Due Today / On Time metadata for an MIS task.
 */
export function getMisTaskCycleInfo(task, now = new Date()) {
  const today = toLocalDay(now) || toLocalDay(new Date());
  const currentWeekMonday = getMondayOfWeek(today);
  const dayName = task?.day_name || "Monday";

  const rawStatus = String(task?.status || "Pending").trim();
  const isDbCompleted = rawStatus.toLowerCase() === "completed";
  const completedDay = isDbCompleted
    ? toLocalDay(task?.completed_at || task?.last_completed_at || task?.updated_at || today)
    : null;
  const startDay = toLocalDay(task?.start_date);
  const createdDay = toLocalDay(task?.created_at) || today;

  let status = rawStatus || "Pending";
  let isCompleted = isDbCompleted;
  let needsRollover = false;
  let nextRolloverStartDateStr = null;
  let scheduledDate = null;

  // Materialized occurrence row from mis_task_occurrences: use its exact due_date & status
  if (task?.is_occurrence || task?.scheduled_for_date) {
    scheduledDate = toLocalDay(task?.due_date || task?.scheduled_for_date) || createdDay;
    status = isDbCompleted ? "Completed" : rawStatus || "Pending";
    isCompleted = isDbCompleted;
  } else if (
    isDbCompleted &&
    completedDay &&
    completedDay < currentWeekMonday &&
    (!startDay || startDay < currentWeekMonday)
  ) {
    // Completed in a previous week -> recur as Pending starting the week after completion
    needsRollover = true;
    isCompleted = false;
    status = "Pending";
    const nextWeekMonday = addDaysLocal(getMondayOfWeek(completedDay), 7);
    scheduledDate = getWeekDateForDayName(nextWeekMonday, dayName);
    nextRolloverStartDateStr = toDateStr(scheduledDate);
  } else if (isDbCompleted) {
    // Completed within the current cycle/week
    isCompleted = true;
    status = "Completed";
    scheduledDate = startDay
      ? firstOccurrenceOnOrAfter(startDay, dayName)
      : firstOccurrenceOnOrAfter(createdDay, dayName);
  } else {
    // Pending or In Progress -> stays pending from its scheduled week date until completed
    isCompleted = false;
    if (startDay) {
      scheduledDate = firstOccurrenceOnOrAfter(startDay, dayName);
    } else if (task?.last_completed_at) {
      const lastDone = toLocalDay(task.last_completed_at);
      if (lastDone && lastDone < currentWeekMonday) {
        scheduledDate = getWeekDateForDayName(
          addDaysLocal(getMondayOfWeek(lastDone), 7),
          dayName
        );
      } else {
        scheduledDate = firstOccurrenceOnOrAfter(createdDay, dayName);
      }
    } else {
      scheduledDate = firstOccurrenceOnOrAfter(createdDay, dayName);
    }
  }

  const scheduledDateStr = toDateStr(scheduledDate);
  const formattedDate = formatDDMMYYYY(scheduledDate);

  let timeliness;
  if (!scheduledDate) {
    timeliness = {
      code: "on_time",
      label: "On Time",
      shortLabel: "On Time",
      delayDays: 0,
      isOverdue: false,
      badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    };
  } else if (isCompleted) {
    const compareDay = completedDay || today;
    const diff = Math.round((compareDay - scheduledDate) / MS_PER_DAY);
    if (diff > 0) {
      timeliness = {
        code: "overdue",
        label: `Overdue (+${diff}d)`,
        shortLabel: "Overdue",
        delayDays: diff,
        isOverdue: true,
        badgeClass: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
      };
    } else {
      timeliness = {
        code: "on_time",
        label: "On Time",
        shortLabel: "On Time",
        delayDays: 0,
        isOverdue: false,
        badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
      };
    }
  } else {
    const diff = Math.round((today - scheduledDate) / MS_PER_DAY);
    if (diff > 0) {
      timeliness = {
        code: "overdue",
        label: `Overdue (${diff}d)`,
        shortLabel: "Overdue",
        delayDays: diff,
        isOverdue: true,
        badgeClass: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
      };
    } else if (diff === 0) {
      timeliness = {
        code: "due_today",
        label: "Due Today",
        shortLabel: "Due Today",
        delayDays: 0,
        isOverdue: false,
        badgeClass: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
      };
    } else {
      timeliness = {
        code: "on_time",
        label: "On Time",
        shortLabel: "On Time",
        delayDays: diff,
        isOverdue: false,
        badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
      };
    }
  }

  return {
    status,
    isCompleted,
    scheduledDate,
    scheduledDateStr,
    formattedDate,
    needsRollover,
    nextRolloverStartDateStr,
    timeliness,
  };
}
