import { Pipe, type PipeTransform } from '@angular/core';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const absolute = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
const compact = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** "há 5 minutos", "ontem", "há 2 semanas". Relógio adiantado do servidor vira "agora mesmo". */
export function relativeDate(iso: string, now = Date.now()): string {
  const elapsed = now - Date.parse(iso);
  if (elapsed < MINUTE) {
    return 'agora mesmo';
  }
  if (elapsed < HOUR) {
    return relative.format(-Math.floor(elapsed / MINUTE), 'minute');
  }
  const days = calendarDays(iso, now);
  if (days === 0) {
    return relative.format(-Math.floor(elapsed / HOUR), 'hour');
  }
  if (days < 7) {
    return relative.format(-days, 'day');
  }
  if (days < 30) {
    return relative.format(-Math.floor(days / 7), 'week');
  }
  if (days < 365) {
    return relative.format(-Math.floor(days / 30.44), 'month');
  }
  return relative.format(-Math.floor(days / 365), 'year');
}

/** Viradas de dia no fuso de quem lê: 23h de ontem é "ontem", não "há 3 horas". */
function calendarDays(iso: string, now: number): number {
  const from = new Date(iso).setHours(0, 0, 0, 0);
  const to = new Date(now).setHours(0, 0, 0, 0);
  return Math.round((to - from) / DAY);
}

@Pipe({ name: 'relativeDate' })
export class RelativeDatePipe implements PipeTransform {
  transform(iso: string): string {
    return relativeDate(iso);
  }
}

/** `long`: "1 de janeiro de 2027 às 10:30". `short`: "01/01/2027, 10:30". */
@Pipe({ name: 'fullDate' })
export class FullDatePipe implements PipeTransform {
  transform(iso: string, size: 'long' | 'short' = 'long'): string {
    return (size === 'long' ? absolute : compact).format(new Date(iso));
  }
}
